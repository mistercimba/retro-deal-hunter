# PriceCharting local PAL miss report

Generated: 2026-12-11T17:49:57.937Z
Matcher: pc-local-7
CeX cleanup: cex-cleanup-2
CeX catalog: 2026-12-11T17:49:04.080Z
PriceCharting catalog: 2026-12-02T21:20:02Z
CeX games checked: 16533
Usable local matches: 10627
Local misses: 5906

## Miss reasons

| Reason | Count |
|---|---:|
| LOCAL_MATCH_FAILED | 5235 |
| NOT_IN_LOCAL_CATALOG | 622 |
| PRICE_DATA_MISSING | 47 |
| AMBIGUOUS_LOCAL_MATCH | 2 |

## Identity miss patterns

| Pattern | Count |
|---|---:|
| QUERY_IS_SUPERSET_OF_CANDIDATE | 2482 |
| CONDITION_OR_COMPLETENESS_QUALIFIER | 729 |
| OTHER_NEAR_MATCH | 713 |
| NUMBER_OR_VERSION_MISMATCH | 698 |
| NO_NEARBY_CANDIDATE | 622 |
| QUERY_IS_SUBSET_OF_CANDIDATE | 416 |
| SINGLE_TOKEN_TYPO_LIKE | 120 |
| EDITION_SIGNAL_MISMATCH | 77 |

## Best nearby score bands

| Score band | Count |
|---|---:|
| 0.80-0.89 | 2225 |
| 0.60-0.69 | 1238 |
| 0.45-0.59 | 921 |
| NONE | 622 |
| 0.70-0.79 | 467 |
| 0.90-1.00 | 384 |

## Misses by platform

| Platform | Misses | Reasons | Top identity patterns |
|---|---:|---|---|
| PS1 | 789 | LOCAL_MATCH_FAILED: 741; NOT_IN_LOCAL_CATALOG: 44; PRICE_DATA_MISSING: 4 | QUERY_IS_SUPERSET_OF_CANDIDATE: 480; NUMBER_OR_VERSION_MISMATCH: 131; CONDITION_OR_COMPLETENESS_QUALIFIER: 106 |
| GBC | 672 | LOCAL_MATCH_FAILED: 583; NOT_IN_LOCAL_CATALOG: 89 | QUERY_IS_SUPERSET_OF_CANDIDATE: 281; CONDITION_OR_COMPLETENESS_QUALIFIER: 145; OTHER_NEAR_MATCH: 114 |
| SNES | 660 | LOCAL_MATCH_FAILED: 598; NOT_IN_LOCAL_CATALOG: 62 | QUERY_IS_SUPERSET_OF_CANDIDATE: 336; CONDITION_OR_COMPLETENESS_QUALIFIER: 128; OTHER_NEAR_MATCH: 82 |
| PS2 | 625 | LOCAL_MATCH_FAILED: 555; NOT_IN_LOCAL_CATALOG: 58; PRICE_DATA_MISSING: 11; AMBIGUOUS_LOCAL_MATCH: 1 | QUERY_IS_SUPERSET_OF_CANDIDATE: 186; NUMBER_OR_VERSION_MISMATCH: 126; OTHER_NEAR_MATCH: 99 |
| Game Boy | 552 | LOCAL_MATCH_FAILED: 518; NOT_IN_LOCAL_CATALOG: 34 | QUERY_IS_SUPERSET_OF_CANDIDATE: 369; CONDITION_OR_COMPLETENESS_QUALIFIER: 87; NO_NEARBY_CANDIDATE: 34 |
| DS | 532 | LOCAL_MATCH_FAILED: 380; NOT_IN_LOCAL_CATALOG: 140; PRICE_DATA_MISSING: 12 | NO_NEARBY_CANDIDATE: 140; OTHER_NEAR_MATCH: 111; QUERY_IS_SUBSET_OF_CANDIDATE: 91 |
| Wii | 423 | LOCAL_MATCH_FAILED: 365; NOT_IN_LOCAL_CATALOG: 52; PRICE_DATA_MISSING: 5; AMBIGUOUS_LOCAL_MATCH: 1 | QUERY_IS_SUPERSET_OF_CANDIDATE: 139; OTHER_NEAR_MATCH: 69; NUMBER_OR_VERSION_MISMATCH: 64 |
| Switch | 412 | LOCAL_MATCH_FAILED: 363; NOT_IN_LOCAL_CATALOG: 37; PRICE_DATA_MISSING: 12 | QUERY_IS_SUBSET_OF_CANDIDATE: 96; QUERY_IS_SUPERSET_OF_CANDIDATE: 72; OTHER_NEAR_MATCH: 59 |
| N64 | 396 | LOCAL_MATCH_FAILED: 374; NOT_IN_LOCAL_CATALOG: 22 | QUERY_IS_SUPERSET_OF_CANDIDATE: 202; CONDITION_OR_COMPLETENESS_QUALIFIER: 97; NUMBER_OR_VERSION_MISMATCH: 51 |
| NES | 316 | LOCAL_MATCH_FAILED: 301; NOT_IN_LOCAL_CATALOG: 15 | QUERY_IS_SUPERSET_OF_CANDIDATE: 207; CONDITION_OR_COMPLETENESS_QUALIFIER: 50; OTHER_NEAR_MATCH: 25 |
| GBA | 194 | LOCAL_MATCH_FAILED: 185; NOT_IN_LOCAL_CATALOG: 9 | QUERY_IS_SUPERSET_OF_CANDIDATE: 65; CONDITION_OR_COMPLETENESS_QUALIFIER: 50; OTHER_NEAR_MATCH: 38 |
| 3DS | 146 | LOCAL_MATCH_FAILED: 105; NOT_IN_LOCAL_CATALOG: 38; PRICE_DATA_MISSING: 3 | NO_NEARBY_CANDIDATE: 38; NUMBER_OR_VERSION_MISMATCH: 31; QUERY_IS_SUBSET_OF_CANDIDATE: 26 |
| GameCube | 142 | LOCAL_MATCH_FAILED: 126; NOT_IN_LOCAL_CATALOG: 16 | QUERY_IS_SUPERSET_OF_CANDIDATE: 55; NUMBER_OR_VERSION_MISMATCH: 26; NO_NEARBY_CANDIDATE: 16 |
| Wii U | 47 | LOCAL_MATCH_FAILED: 41; NOT_IN_LOCAL_CATALOG: 6 | QUERY_IS_SUPERSET_OF_CANDIDATE: 14; NUMBER_OR_VERSION_MISMATCH: 11; QUERY_IS_SUBSET_OF_CANDIDATE: 6 |

## Example misses

### LOCAL_MATCH_FAILED

- 3DS | Lego Batman 2 (No Toy) | lookup: Lego Batman 2 (No Toy) | pattern: CONDITION_OR_COMPLETENESS_QUALIFIER | nearby: LEGO Batman 2 DC Super Heroes (0.5), LEGO Batman 3: Beyond Gotham (0.5)
- 3DS | Metroid: Samus Returns LE (No DLC) W/ Artbook, Pin Badge & Soundtrack | lookup: Metroid: Samus Returns LE (No DLC) W/ Artbook, Pin Badge & Soundtrack | pattern: CONDITION_OR_COMPLETENESS_QUALIFIER | nearby: Metroid Samus Returns (0.462)
- Game Boy | Aerostar, w/Manual, Sem Manual, Caixa | lookup: Aerostar, w/Manual, Sem Manual, Caixa | pattern: CONDITION_OR_COMPLETENESS_QUALIFIER | nearby: Aerostar (0.667)
- Game Boy | Altered Space: A 3-D Alien Adventure, Sem Caixa | lookup: Altered Space: A 3-D Alien Adventure, Sem Caixa | pattern: CONDITION_OR_COMPLETENESS_QUALIFIER | nearby: Altered Space (0.667)
- Game Boy | Altered Space: A 3-D Alien Adventure, Sem Manual, Caixa | lookup: Altered Space: A 3-D Alien Adventure, Sem Manual, Caixa | pattern: CONDITION_OR_COMPLETENESS_QUALIFIER | nearby: Altered Space (0.571)
- Game Boy | Arcade Classic No. 1: Asteroids & Missile Command, Sem Caixa | lookup: Arcade Classic No. 1: Asteroids & Missile Command, Sem Caixa | pattern: CONDITION_OR_COMPLETENESS_QUALIFIER | nearby: Arcade Classic: Asteroids and Missile Command (0.909), Missile Command (0.5)
- Game Boy | Arcade Classic No. 1: Asteroids & Missile Command, Sem Manual, Caixa | lookup: Arcade Classic No. 1: Asteroids & Missile Command, Sem Manual, Caixa | pattern: CONDITION_OR_COMPLETENESS_QUALIFIER | nearby: Arcade Classic: Asteroids and Missile Command (0.833)
- Game Boy | Arcade Classic No. 2: Centipede & Millipede, Sem Caixa | lookup: Arcade Classic No. 2: Centipede & Millipede, Sem Caixa | pattern: CONDITION_OR_COMPLETENESS_QUALIFIER | nearby: Arcade Classic 2: Centipede and Millipede (0.889)

### NOT_IN_LOCAL_CATALOG

- 3DS | Alexandra Sederman | lookup: Alexandra Sederman | pattern: NO_NEARBY_CANDIDATE
- 3DS | Animal Hospital | lookup: Animal Hospital | pattern: NO_NEARBY_CANDIDATE
- 3DS | Animalz Diversion En La Playa | lookup: Animalz Diversion En La Playa | pattern: NO_NEARBY_CANDIDATE
- 3DS | Barbie: Salón De Belleza Para Mascotas | lookup: Barbie: Salón De Belleza Para Mascotas | pattern: NO_NEARBY_CANDIDATE
- 3DS | Croods, Os - Festa Pre-Historica | lookup: Croods, Os - Festa Pre-Historica | pattern: NO_NEARBY_CANDIDATE
- 3DS | Disney Princess: My Fairytale Adventure | lookup: Disney Princess: My Fairytale Adventure | pattern: NO_NEARBY_CANDIDATE
- 3DS | Dragon Quest VIII: El Periplo Del Rey Maldito | lookup: Dragon Quest VIII: El Periplo Del Rey Maldito | pattern: NO_NEARBY_CANDIDATE
- 3DS | Dual Pen Sports (Include Stylus) | lookup: Dual Pen Sports (Include Stylus) | pattern: NO_NEARBY_CANDIDATE

### PRICE_DATA_MISSING

- 3DS | Hot Wheels Worlds Best Driver | lookup: Hot Wheels Worlds Best Driver
- 3DS | Petz Beach | lookup: Petz Beach
- 3DS | Topmodel 3D | lookup: Topmodel 3D
- DS | Asterix - These Romans Are Crazy! | lookup: Asterix - These Romans Are Crazy!
- DS | Call of Atlantis | lookup: Call of Atlantis
- DS | Dance Floor | lookup: Dance Floor
- DS | Foot 2 Rue | lookup: Foot 2 Rue
- DS | I Did It Mum! 2 (Girl) | lookup: I Did It Mum! 2 (Girl)

### AMBIGUOUS_LOCAL_MATCH

- PS2 | Eye Toy Play Hero (Solo Juego) | lookup: Eye Toy Play Hero | nearby: Eye Toy Play Hero (1), Eyetoy Play: Hero (1), Eyetoy Play: Hero [Bundle] (0.857)
- Wii | Bit Trip Complete | lookup: Bit Trip Complete | nearby: Bit Trip Complete (1), Bit.Trip Complete (1)

## Examples by identity miss pattern

### QUERY_IS_SUPERSET_OF_CANDIDATE

- 3DS | Cartoon Network - Battle Crashers → Battle Crashers (0.667)
- 3DS | Disney Big Hero 6: Battle in the Bay → Big Hero 6: Battle In The Bay (0.909)
- 3DS | Disney Planes - Fire & Rescue → Planes: Fire & Rescue (0.857)
- 3DS | Final Fantasy Explorers Collector's Edition (w/ OST, 3DS Case, Artbook) → Final Fantasy Explorers [Collector's Edition] (0.727)
- 3DS | Fire Emblem Echoes: Shadows of Valentia - Edição Limitada → Fire Emblem Echoes: Shadows Of Valentia (0.909)
- 3DS | Fire Emblem Warriors (New 3DS Only) → Fire Emblem Warriors (0.75)

### CONDITION_OR_COMPLETENESS_QUALIFIER

- 3DS | Lego Batman 2 (No Toy) → LEGO Batman 2 DC Super Heroes (0.5)
- 3DS | Metroid: Samus Returns LE (No DLC) W/ Artbook, Pin Badge & Soundtrack → Metroid Samus Returns (0.462)
- Game Boy | Aerostar, w/Manual, Sem Manual, Caixa → Aerostar (0.667)
- Game Boy | Altered Space: A 3-D Alien Adventure, Sem Caixa → Altered Space (0.667)
- Game Boy | Altered Space: A 3-D Alien Adventure, Sem Manual, Caixa → Altered Space (0.571)
- Game Boy | Arcade Classic No. 1: Asteroids & Missile Command, Sem Caixa → Arcade Classic: Asteroids and Missile Command (0.909)

### OTHER_NEAR_MATCH

- 3DS | Around the World with Hello Kitty and Fr → Around the World with Hello Kitty and Friends (0.8)
- 3DS | Bravely Second: End Layer Deluxe Collector's Ed. +Statue/Book/CD → Bravely Second: End Layer [Collector's Edition] (0.667)
- 3DS | Carnival Far West 3D → Carnival Games Wild West 3D (0.667)
- 3DS | Hello Kitty And Friends: Rock 'n' World Tour → Hello Kitty & Friends: Rockin' World Tour (0.833)
- 3DS | Hello Kitty Happy Family → Hello Kitty Happy Happy Family (1)
- 3DS | I Love My Dogs → I Love My Horse (0.667)

### NUMBER_OR_VERSION_MISMATCH

- 3DS | 3D Game Collection - 55-in-1 → 3D Game Collection (0.667)
- 3DS | Andro Dunos II/2 → Andro Dunos II (1)
- 3DS | Anglers Club: Ultimate Bass Fishing → Angler's Club: Ultimate Bass Fishing 3D (0.727)
- 3DS | Carnival Wild West → Carnival Games Wild West 3D (0.75)
- 3DS | Combat of The Giants - Dinosaurs → Combat of Giants: Dinosaurs 3D (0.857)
- 3DS | Cradle Egypt 2 → Jewel Master: Cradle of Egypt 2 3D (0.571)

### NO_NEARBY_CANDIDATE

- 3DS | Alexandra Sederman
- 3DS | Animal Hospital
- 3DS | Animalz Diversion En La Playa
- 3DS | Barbie: Salón De Belleza Para Mascotas
- 3DS | Croods, Os - Festa Pre-Historica
- 3DS | Disney Princess: My Fairytale Adventure

### QUERY_IS_SUBSET_OF_CANDIDATE

- 3DS | Bella Sara 2 → Bella Sara 2: The Magic of Drasilmare (0.667)
- 3DS | Big Hero 6 → Big Hero 6: Battle In The Bay (0.571)
- 3DS | Castlevania Lords Of Shadow → Castlevania: Lords of Shadow Mirror of Fate (0.75)
- 3DS | Chevrolet Camaro 3D → Chevrolet Camaro Wild Ride 3D (0.75)
- 3DS | Dr. Kawashima's Devilish Brain Training → Dr Kawashima's Devilish Brain Training: Can You Stay Focused (0.714)
- 3DS | Etrian Odyssey IV → Etrian Odyssey IV: Legends Of The Titan (0.75)

### SINGLE_TOKEN_TYPO_LIKE

- 3DS | 7th Dragon III: Code VFO → 7th Dragon III Code VFD (0.8)
- 3DS | Ben 10 Galatic Racing → Ben 10: Galactic Racing (0.75)
- 3DS | Gummy Bears Magic Medallion → Gummy Bears Magical Medallion (0.75)
- 3DS | Hollywood Fame: Hidden Object Adventures → Hollywood Fame: Hidden Object Adventure (0.8)
- 3DS | Lego Legends Of Chima - Javal's Journey → LEGO Legends of Chima: Laval's Journey (0.8)
- 3DS | Marvel Super Hero Squad: Infinity Gauntl → Marvel Super Hero Squad: The Infinity Gauntlet (0.8)

### EDITION_SIGNAL_MISMATCH

- 3DS | Beyblade Evolution Limited Collectors Edition → Beyblade: Evolution (0.667)
- 3DS | Fire Emblem Fates L.E. (Birthright+Conquest+Revelation) W/Book&Steelbook → Fire Emblem Fates Birthright (0.667)
- Game Boy | Super Breakout & Battlezone, + Manual, Caixa → Arcade Classics: Super Breakout and Battlezone (0.571)
- Game Boy | Super Breakout & Battlezone, Perfeito → Arcade Classics: Super Breakout and Battlezone (0.571)
- GameCube | Mario Kart Double Dash (Com Zelda Bonus Disc), + Manual, Caixa → Mario Kart Double Dash & Zelda [Collector's Edition] (0.714)
- GameCube | Mario Kart Double Dash (Com Zelda Bonus Disc), Perfeito → Mario Kart Double Dash & Zelda [Collector's Edition] (0.714)

