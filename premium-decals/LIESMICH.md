# BoostHub: zehn Premium-Aufkleber für den Octane

Jeder Ordner in `designs` ist ein fertiges Design, wie `core/plugins/car-presets/decal-designs.js` es beschreibt.

| Name | Ordner |
| --- | --- |
| Supernova | 93534dfe1bb0e2c1 |
| Dragonlord | 874cd49704456848 |
| Kintsugi | 16ec760fdb8d41f9 |
| Neon Skyline | ff93cd5adb922b00 |
| Obsidian | 37d652552532bee0 |
| Prisma | 2e6f4006fc740a53 |
| Stormbreaker | 488c87049a69d1e5 |
| Tsunami | 16f3bb3deafb264d |
| Zero Day | e953e1f2d3ee1b8d |
| Hanami | c9dc573a2f19c0e4 |

## Exklusiv vergeben: mit Codes (docs/DECAL-CODES.md)

    node scripts/decal-codes.js pack premium-decals/designs
    node scripts/decal-codes.js upload all
    node scripts/decal-codes.js make all 5 supporters

Vorher einmal `setup` und der Server. **Diesen Ordner vor dem Merge aus dem PR nehmen** (er ist ein eigener Commit): Das Repo ist öffentlich.

## Kosten auf der Grafikkarte messen

    bakkesmod\build\rlcc_anim_bench.exe design premium-decals\designs\<Ordner> "<Ordner für Bilder>"

