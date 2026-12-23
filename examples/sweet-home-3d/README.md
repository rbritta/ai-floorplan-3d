# An apartment drawn in Sweet Home 3D

`example-apartment.sh3d` is a real apartment, ten rooms and an enclosed terrace, drawn by hand in [Sweet Home 3D](https://www.sweethome3d.com) with its furniture, its colours and its textures. It opens in Sweet Home 3D as it is, and one command makes a house of it here:

```
node bin/cli.js import-sh3d examples/sweet-home-3d/example-apartment.sh3d apartment houses/apartment --name "Example apartment"
node bin/cli.js serve        # http://127.0.0.1:3127/h/apartment/3d.html
```

The live demo of the apartment ([3D](https://rbritta.github.io/ai-floorplan-3d/apartment/3d.html), [plan](https://rbritta.github.io/ai-floorplan-3d/apartment/plan.html)) is made from this file by that same command on every publication, with nothing touched by hand; what is set afterwards is only how the 3D opens: the angle, the walls cut low and no labels.

What was changed from the original drawing: the names are in English, and the pieces and pictures whose licence nobody could tell were replaced with free ones. The walls, the rooms, the openings and the place of every piece are as they were drawn.

## Credits

The models and the textures are the work of the people below, each under its own licence, which goes with the file and with any house made from it. Where the catalogue offers a choice of licences, the one named here is the one used. Sizes and colours are the ones chosen in the drawing.

| Piece | Model in the catalogue | Author | Licence |
| --- | --- | --- | --- |
| Niches | made for this example | this project | MIT, like this repository |
| Wardrobe | `Blend Swap CC-0#wardrobeWithSlidingDoors` | Ashaihullin | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| Chair | `Blend Swap CC-BY#plaidChair` | Cezar | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Curtains | `eTeks#curtains` | eTeks | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Door | `eTeks#door` | eTeks | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Fridge | `eTeks#fridgeFreezer` | eTeks | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Glazing | `eTeks#frenchWindow85x200` | eTeks | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Laundry basket, Barbecue, Pouf | `eTeks#texturableBox` | eTeks | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Laundry cabinet | `eTeks#kitchenUpperCabinet` | eTeks | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Window | `eTeks#doubleWindow126x163` | eTeks | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Rug | `Kator Legaz#oriental-rug` | Kator Legaz | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Utility shelves | `Kator Legaz#utility-shelving` | Kator Legaz | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Cooker | `LucaPresidente#cucina` | LucaPresidente | [Free Art License 1.3](https://artlibre.org/licence/lal/en/) |
| Corner cabinet 30° | `LucaPresidente#curvaInterna30` | LucaPresidente | [Free Art License 1.3](https://artlibre.org/licence/lal/en/) |
| File cabinet | `LucaPresidente#mobile45160W` | LucaPresidente | [Free Art License 1.3](https://artlibre.org/licence/lal/en/) |
| Sideboard | `LucaPresidente#credenza` | LucaPresidente | [Free Art License 1.3](https://artlibre.org/licence/lal/en/) |
| Bedside table | `Blend Swap CC-0#bedsideTable2` | Nhumrod | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| Dining table | `OlaKristianHoff#table_granmother_marble` | Ola-Kristian Hoff | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Glass panel | `OlaKristianHoff#window_shop` | Ola-Kristian Hoff | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| High shelves | `OlaKristianHoff#shelves_storage_steel` | Ola-Kristian Hoff | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Sofa | `PeterSmolik#sofa1` | Peter Smolik | [Free Art License 1.3](https://artlibre.org/licence/lal/en/) |
| Cabinet | `Pastierovic#cabinet` | Robert Pastierovic | [Free Art License 1.3](https://artlibre.org/licence/lal/en/) |
| Drawers | `Pastierovic#drawers` | Robert Pastierovic | [Free Art License 1.3](https://artlibre.org/licence/lal/en/) |
| Kitchen sink | `Pastierovic#cabinetWithBasin` | Robert Pastierovic | [Free Art License 1.3](https://artlibre.org/licence/lal/en/) |
| Upper cabinet | `Pastierovic#upperCabinet` | Robert Pastierovic | [Free Art License 1.3](https://artlibre.org/licence/lal/en/) |
| Sliding door | `Scopia#window_2x1_with_sliders` | Scopia | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Television | `Scopia#wall-flat-tv` | Scopia | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Toaster | `Scopia#toaster` | Scopia | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Washing machine | `Scopia#clothes_washing_machine` | Scopia | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Printer table, Desk | `Blend Swap CC-BY#simpleDesk` | SirOccor | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Bed | `Blend Swap CC-0#bed3` | SVAFnemesis | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| Glass door cabinet | `Blend Swap CC-0#glassDoorCabinet` | Vladoffsky | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| Oven tower | `Blend Swap CC-0#highCabinet` | Vladoffsky | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| Office desk | `Blend Swap CC-0#lbDesk` | Wiresoulstudio | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |

| Texture | In the catalogue | Author | Licence |
| --- | --- | --- | --- |
| Hairy gray floor carpeting | `eTeksScopia#hairy-gray-floor-carpeting` | Scopia | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Beech | `Puybaret#beech` | Emmanuel Puybaret | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Beige rattan | `eTeksScopia#rattan-texture-3` | Scopia | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Gray metal | `eTeksScopia#gray-metal-floor` | Scopia | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Beige leather | `eTeksScopia#beige-leather` | Scopia | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Blue jean | `eTeksScopia#blue-fabric` | Scopia | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Bleached wood | `Puybaret#bleachedWood` | Emmanuel Puybaret | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Pastel brown sponge wallpaint | `eTeksScopia#pastel-brown-sponge-wallpaint` | Scopia | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Oak | `Puybaret#oak2` | Emmanuel Puybaret | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Pastel gray sponge wallpaint | `eTeksScopia#pastel-gray-sponge-wallpaint` | Scopia | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Dark granite | `eTeksScopia#dark-granite-cook-tops` | Scopia | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Beige bricks | `eTeksScopia#beige-bricks-wall-bricks` | Scopia | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Oak wooden floor | `eTeksScopia#oak-brown-parquet` | Scopia | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Grey tiles | `eTeks#greyTile` | eTeks | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Grey stoneware slabs | made for this example | this project | MIT, like this repository |

The names in the second column are those of the [Sweet Home 3D libraries](https://www.sweethome3d.com/download/) of models and textures, where each file comes from. The materials of the chair were renamed.
