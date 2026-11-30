//! The per-pixel loops of the simulator's perception, compiled to WebAssembly.
//! vision.js holds the same loops in JavaScript and uses them when this module cannot load;
//! both must give identical results.
#![no_std]

use core::arch::wasm32::{memory_grow, memory_size};
use core::slice::{from_raw_parts, from_raw_parts_mut};

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    loop {}
}

extern "C" {
    static __heap_base: u8;
}

static mut TOP: usize = 0;

/// Forgets every block handed out so far.
#[no_mangle]
pub unsafe extern "C" fn reset() {
    TOP = &__heap_base as *const u8 as usize;
}

/// Hands out a block of memory, aligned to eight bytes. Returns null when memory cannot grow.
#[no_mangle]
pub unsafe extern "C" fn alloc(bytes: usize) -> *mut u8 {
    if TOP == 0 {
        reset();
    }
    let at = (TOP + 7) & !7;
    let end = at + bytes;
    let have = memory_size(0) * 65536;
    if end > have && memory_grow(0, (end - have + 65535) / 65536) == usize::MAX {
        return core::ptr::null_mut();
    }
    TOP = end;
    at as *mut u8
}

/// Where the next block will start. With release() this frees everything handed out after it.
#[no_mangle]
pub unsafe extern "C" fn mark() -> usize {
    if TOP == 0 {
        reset();
    }
    TOP
}

#[no_mangle]
pub unsafe extern "C" fn release(to: usize) {
    TOP = to;
}

/// The ground remembered. `pix` is the map around the car (RGBA, alpha 255 where a camera
/// sees the ground now, 0 elsewhere); `memory` is a picture of the whole town in street
/// coordinates (alpha 255 where something was once seen). Cells seen now are written into the
/// memory. Cells not seen now are filled from it, dimmed, or with the given background colour
/// when that place has never been seen. On return every alpha in `pix` is 255.
#[no_mangle]
pub unsafe extern "C" fn recall(
    pix: *mut u8, width: usize, height: usize, step: f32, rear: f32,
    x: f32, z: f32, sin: f32, cos: f32,
    memory: *mut u8, across: usize, down: usize, left: f32, top: f32, grain: f32,
    background: u32, fill: u32,
) {
    let pix = from_raw_parts_mut(pix, width * height * 4);
    let memory = from_raw_parts_mut(memory, across * down * 4);
    let back = [(background >> 16) as u8, (background >> 8) as u8, background as u8];
    for j in 0..height {
        let f = (j as f32 + 0.5) * step - rear;
        for i in 0..width {
            let side = (i as f32 + 0.5 - width as f32 * 0.5) * step;
            let mx = (x + side * cos + f * sin - left) / grain;
            let mz = (z + side * sin - f * cos - top) / grain;
            let p = (j * width + i) * 4;
            let inside = mx >= 0.0 && mz >= 0.0 && (mx as usize) < across && (mz as usize) < down;
            let q = if inside { ((mz as usize) * across + mx as usize) * 4 } else { 0 };
            if pix[p + 3] != 0 {
                if inside {
                    memory[q] = pix[p];
                    memory[q + 1] = pix[p + 1];
                    memory[q + 2] = pix[p + 2];
                    memory[q + 3] = 255;
                }
            } else if fill == 0 {
                // Remembering only: what is not seen now stays unseen.
                continue;
            } else if inside && memory[q + 3] != 0 {
                // Remembered ground is shown darker than ground seen now: 11/16 of its brightness.
                pix[p] = ((memory[q] as u32 * 11) >> 4) as u8;
                pix[p + 1] = ((memory[q + 1] as u32 * 11) >> 4) as u8;
                pix[p + 2] = ((memory[q + 2] as u32 * 11) >> 4) as u8;
            } else {
                pix[p] = back[0];
                pix[p + 1] = back[1];
                pix[p + 2] = back[2];
            }
            pix[p + 3] = 255;
        }
    }
}

/// Turns a label picture (RGBA) into one id per pixel through a 15-bit colour table.
#[no_mangle]
pub unsafe extern "C" fn classify(rgba: *const u8, pixels: usize, lut: *const u8, out: *mut u8) {
    let rgba = from_raw_parts(rgba, pixels * 4);
    let lut = from_raw_parts(lut, 32768);
    let out = from_raw_parts_mut(out, pixels);
    for (i, px) in rgba.chunks_exact(4).enumerate() {
        let key = ((px[0] as usize >> 3) << 10) | ((px[1] as usize >> 3) << 5) | (px[2] as usize >> 3);
        out[i] = lut[key];
    }
}

/// The same as classify, for one camera's picture where it lies in the atlas that all the
/// pictures are read back into. The atlas is `across` pixels wide; the picture starts `left`
/// pixels in and `bottom` rows up. Rows run bottom to top there, so they are taken in reverse.
#[no_mangle]
pub unsafe extern "C" fn classify_part(
    atlas: *const u8, across: usize, left: usize, bottom: usize,
    width: usize, height: usize, lut: *const u8, out: *mut u8,
) {
    let lut = from_raw_parts(lut, 32768);
    let out = from_raw_parts_mut(out, width * height);
    for y in 0..height {
        let row = from_raw_parts(atlas.add(((bottom + height - 1 - y) * across + left) * 4), width * 4);
        for (x, px) in row.chunks_exact(4).enumerate() {
            let key = ((px[0] as usize >> 3) << 10) | ((px[1] as usize >> 3) << 5) | (px[2] as usize >> 3);
            out[y * width + x] = lut[key];
        }
    }
}

/// Finds the connected regions of object pixels (ids from 5 up, foliage 11 left out).
/// Each region's pixels are written to `queue` one after another, and nine numbers per region
/// to `regions`: id, first place in the queue, pixel count, least and greatest column, least
/// and greatest row, sum of columns, sum of rows. Returns the number of regions written.
#[no_mangle]
pub unsafe extern "C" fn flood(
    labels: *const u8, width: usize, height: usize,
    seen: *mut u8, queue: *mut i32, regions: *mut i32, most: usize,
) -> usize {
    let n = width * height;
    let labels = from_raw_parts(labels, n);
    let seen = from_raw_parts_mut(seen, n);
    let queue = from_raw_parts_mut(queue, n);
    let regions = from_raw_parts_mut(regions, most * 9);
    seen.fill(0);
    let (mut count, mut base) = (0usize, 0usize);
    for i in 0..n {
        let sample = labels[i];
        if sample < 5 || sample == 11 || seen[i] != 0 {
            continue;
        }
        if count == most {
            break;
        }
        let (mut head, mut tail) = (base, base + 1);
        let (mut min_x, mut max_x, mut min_y, mut max_y) = (width, 0usize, height, 0usize);
        let (mut sx, mut sy) = (0i32, 0i32);
        queue[base] = i as i32;
        seen[i] = 1;
        while head < tail {
            let p = queue[head] as usize;
            head += 1;
            let (x, y) = (p % width, p / width);
            if x < min_x { min_x = x; }
            if x > max_x { max_x = x; }
            if y < min_y { min_y = y; }
            if y > max_y { max_y = y; }
            sx += x as i32;
            sy += y as i32;
            let mut visit = |q: usize| {
                if seen[q] == 0 && labels[q] == sample {
                    seen[q] = 1;
                    queue[tail] = q as i32;
                    tail += 1;
                }
            };
            if x > 0 { visit(p - 1); }
            if x < width - 1 { visit(p + 1); }
            if y > 0 { visit(p - width); }
            if y < height - 1 { visit(p + width); }
        }
        let r = &mut regions[count * 9..count * 9 + 9];
        r[0] = sample as i32;
        r[1] = base as i32;
        r[2] = (tail - base) as i32;
        r[3] = min_x as i32;
        r[4] = max_x as i32;
        r[5] = min_y as i32;
        r[6] = max_y as i32;
        r[7] = sx;
        r[8] = sy;
        count += 1;
        base = tail;
    }
    count
}

/// Fills the ground map. Each cell lists up to eight camera pixels that look at it, best
/// first; the first one that shows a ground surface (ids 1 to 4) in a working camera wins.
#[no_mangle]
pub unsafe extern "C" fn ground(
    indices: *const i32, cells: usize, maps: *const u8, pixels: usize, cameras: usize,
    enabled: *const u8, surface: *mut u8, source: *mut i32,
) {
    let indices = from_raw_parts(indices, cells * 8);
    let maps = from_raw_parts(maps, pixels * cameras);
    let enabled = from_raw_parts(enabled, cameras);
    let surface = from_raw_parts_mut(surface, cells);
    let source = from_raw_parts_mut(source, cells);
    for i in 0..cells {
        surface[i] = 0;
        source[i] = -1;
        for &idx in &indices[i * 8..i * 8 + 8] {
            if idx < 0 {
                break;
            }
            let idx = idx as usize;
            if enabled[idx / pixels] == 0 {
                continue;
            }
            let value = maps[idx];
            if (1..=4).contains(&value) {
                surface[i] = value;
                source[i] = idx as i32;
                break;
            }
        }
    }
}
