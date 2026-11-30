# FSV (Full Self-View)

**Not FSD. FSV.**

A driving-perception simulator that runs in the browser. A car with eight cameras drives through a virtual town, and its surroundings are redrawn in a 3D navigation view from those camera pictures.

**Play it: https://airlee-dev.github.io/fsv/**

You can take the wheel yourself: **W A S D** or the arrow keys, and watch the 3D view follow what the cameras see as you drive.

## Why this exists

FSV was made after watching Tesla's FSD. It builds a virtual town with traffic, mounts cameras on a car the way a Tesla carries them, and combines what those cameras record into one view of the surroundings, as FSD does. It is still a long way behind the real thing: finding objects is replaced by labels the simulator already knows, and nothing here drives a real car.

FSV is a hobby project and is not affiliated with Tesla.

The page is in English or Korean. Add `?lang=en` or `?lang=ko` for the language and `?w=320` for a lower camera resolution.

Made by **airlee**, a solo developer in Korea. Other work: [PhotoVim](https://photovim.com/) — a free online photo editor that opens PSD files; [Pawhonor](https://pawhonor.com/) — an online memorial space for pets.

Questions, bug reports and ideas are welcome: [open an issue](https://github.com/airlee-dev/fsv/issues).

Source code (MIT): https://github.com/airlee-dev/fsv-src

Third-party material inside the page: Three.js (MIT, see THREE-LICENSE.txt) and Poly Haven photographs (CC0).
