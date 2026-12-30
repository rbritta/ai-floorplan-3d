// What a piece, an opening or a room of a Sweet Home 3D file is, by the words of its names: the program has no field
// for it, only names people typed and the ids of its catalogues ("eTeks#bedsideTable2", "Televisão de parede").

/** A name as lowercase words with no accents: "bedsideTable2" and "Bedside_table" are both "bedside table". */
export const wordsOf = text =>
  String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[^A-Za-z]+/g, ' ')
    .trim()
    .toLowerCase();

const words = list => new RegExp(`\\b(?:${list})\\b`);
/**
 * [words, kind, room]: the first line that fits says what a piece is. A kind of null is a thing with no drawing of
 * its own here. `room` is what the piece says about the room it stands in. The order matters: "cooker hood" is a hood,
 * "bedside table" no bed, "TV unit" no TV.
 */
const PIECES = [
  ['cooker hood|range hood|(kitchen|extractor) (hood|fan)|hood|coifa|exaustor|hotte|campana', 'hood', 'kitchen'],
  [
    '(wash|clothes|laundry)[a-z ]* (machine|dryer|washer)|washing machine|washer|dryer|tumble dryer',
    'washer',
    'laundry',
  ],
  ['lava (e seca|roupas?)|maquina de lavar( roupas?)?|lavadora|secadora|lave linge|seche linge', 'washer', 'laundry'],
  ['robot (vacuum|cleaner)( cleaner)?|roomba|robo aspirador|aspirador robo', 'robot-vacuum', null],
  ['laundry (basket|sink|tub)|tanque( de lavar)?', null, 'laundry'],
  ['dish ?washer|lava loucas?|lave vaisselle|lavavajillas', 'dishwasher', 'kitchen'],
  ['micro ?wave( oven)?|micro ?ondas|micro onde', 'microwave', 'kitchen'],
  ['cook ?top|hob|plaque de cuisson', 'cooktop', 'kitchen'],
  ['cooker|stove|range|fogao|cuisiniere|gaziniere|cucina|cocina', 'stove', 'kitchen'],
  ['oven|forno|horno', 'oven', 'kitchen'],
  ['fridge|refrigerator|freezer|geladeira|refrigerador|frigobar|frigo|nevera', 'fridge', 'kitchen'],
  ['barbecue|bbq|grill|churrasqueira|parrilla', 'grill', 'terrace'],
  ['toilets?|wc|water closet|vaso sanitario|privada|bacia sanitaria|bidet?|urinal|inodoro', 'toilet', 'bathroom'],
  ['bath ?tub|bath|banheira|baignoire|banera|jacuzzi|hot tub', 'bathtub', 'bathroom'],
  ['shower( (cabin|tray|box|screen))?|chuveiro|box de banho|ducha|douche', 'shower', 'bathroom'],
  [
    'wash ?basin|vanity|lavatorio|lavabo|cuba|bathroom (sink|cabinet|furniture)|gabinete de banheiro',
    'vanity',
    'bathroom',
  ],
  ['(kitchen )?sink|cabinet (with )?(basin|sink)|pia|evier|fregadero|basin', 'sink', 'kitchen'],
  ['kitchen (island|counter|cabinet|furniture)|counter ?top|worktop|bancada|balcao de cozinha', 'counter', 'kitchen'],
  ['corner sofa|sectional( sofa)?|sofa (de canto|em l|d angle|l)|canape d angle', 'corner-sofa', 'living'],
  ['sofa( bed)?|couch|loveseat|canape|divan|settee', 'sofa', 'living'],
  ['chaise longue|sun ?(bed|lounger)|lounger|deck ?chair|espreguicadeira|transat|tumbona', 'lounger', 'terrace'],
  ['arm ?chair|poltrona|fauteuil|sillon|recliner|rocking chair', 'armchair', 'living'],
  ['(office|desk|swivel|gaming) chair|cadeira (de escritorio|giratoria|gamer)', 'office-chair', 'office'],
  ['(bar )?stools?|banqueta|tabouret|taburete|puffs?|pufe|pouff?|ottoman|foot ?stool', 'stool', null],
  ['bench|banco|banquette', 'bench', null],
  ['(tv|television|media) (unit|stand|cabinet|table|furniture|console)|rack( de tv)?|meuble tv', 'buffet', 'living'],
  ['bed ?side( (table|cabinet))?|night ?(stand|table)|criado mudo|mesa de cabeceira|chevet|mesita', 'cabinet', null],
  ['(dining|table) (set|and chairs)|conjunto de jantar|mesa com cadeiras', 'dining', 'dining'],
  ['dining table|mesa de jantar|table a manger', 'table', 'dining'],
  ['(cradle|crib|cot|berco|cuna|berceau)', 'bed', 'bedroom'],
  ['((double|single|bunk|queen|king)( size)? )?beds?|cama|beliche|litera|lit', 'bed', 'bedroom'],
  ['desks?|escrivaninha|bureau|escritorio|work ?station', 'desk', 'office'],
  ['chairs?|cadeiras?|chaise|sillas?', 'chair', null],
  ['tables?|mesas?', 'table', null],
  ['wardrobes?|closet|guarda roupas?|roupeiro|armoire|penderie', 'wardrobe', 'bedroom'],
  ['side ?board|buffet|credenza|aparador|dresser|chest( of drawers)?|commode|comoda|cristaleira', 'buffet', null],
  ['wine (rack|cooler|cellar)|adega', 'wine-rack', null],
  ['shel(f|ves|ving)|book ?(case|shelf|shelves)|estante|prateleiras?|etageres?|nich[eo]s?|librero', 'shelf', null],
  [
    'cabinets?|cupboards?|drawers?|armarios?|gabinetes?|gaveteiro|placard|file storage|filing|lockers?',
    'cabinet',
    null,
  ],
  ['d printer|impressora d|imprimante d', '3d-printer', 'office'], // "3D printer": the digits are gone by here
  ['((computer|pc) )?(monitor|screen)|monitor de (pc|computador)', 'monitor', 'office'],
  ['tv|television|televisao|televisor|smart ?tv|flat ?tv', 'tv', 'living'],
  ['mirrors?|espelhos?|miroir|espejo', 'mirror', null],
  ['shag( rug)?|tapete felpudo', 'shag-rug', null],
  ['rugs?|carpets?|tapetes?|tapis|alfombra', 'rug', null],
  ['curtains?|cortinas?|rideaux?|drapes|(roller |venetian )?blinds?|persianas?', 'curtain', null],
  ['chandelier|lustre|candelabro', 'chandelier', null],
  ['pendant( (lamp|light))?|(luminaria )?pendente|suspension|hanging lamp', 'pendant', null],
  ['sconce|arandela|applique|wall (lamp|light)', 'sconce', null],
  ['flood ?light|refletor|projecteur', 'floodlight', null],
  ['led strip|fita (de )?led', 'strip', null],
  ['lamps?|lights?|luminarias?|lampada|spots?|plafon|abajur|ceiling lamp', 'light', null],
  ['air condition(er|ing)|split|ar condicionado|climatiseur|aire acondicionado', 'ac', null],
  ['power (outlet|socket)|outlet|socket|tomada|prise', 'outlet', null],
  ['(light )?switch|interruptor|interrupteur', 'switch', null],
  ['electric(al)? panel|quadro (de luz|eletrico)', 'panel', null],
  ['(security )?camera|cctv', 'camera', null],
  ['router|roteador|wi ?fi|access point', 'ap', null],
  ['guitars?|guitarra|violao', 'guitar', null],
  ['gas (bottle|cylinder)|botijao', 'gas-bottle', 'kitchen'],
  ['water (filter|dispenser|purifier)|purificador|bebedouro', 'water-filter', 'kitchen'],
  ['bamboos?|bambus?|bambou', 'bamboo', null],
  ['palms?( tree)?|palmeira|coqueiro|palmier', 'palm', null],
  ['pine( tree)?|cypress|fir( tree)?|conifer|pinheiro|cipreste', 'pine', null],
  ['hedge|cerca viva|haie|seto', 'hedge', null],
  ['bush(es)?|shrubs?|arbustos?|buisson', 'bush', null],
  ['trees?|arvores?|arbres?|arbol', 'tree', null],
  ['(pot(ted)? )?plants?|flowers?|flor(es)?|planta|vaso( de planta)?|orchid|cactus|bonsai|plante', 'plant', null],
  ['cars?|carro|automovel|voiture|coche|suv|sedan', 'car', 'garage'],
  ['stairs?|stair ?case|escadas?|escalier|escalera|ladder|steps', 'steps', null],
  ['columns?|pillars?|colunas?|pilar(es)?|poteau|beams?|vigas?|poutre|half wall|mureta', 'wall', null],
  ['(shop )?window|glass( panel| pane| wall)?|vidros?|vitre|guarda corpo de vidro', 'glass', null],
].map(([list, kind, room]) => [words(list), kind, room]);
const LAMPS = ['light', 'pendant', 'chandelier', 'sconce', 'floodlight', 'strip'];

/**
 * What a piece is: { kind, room, layer }, by the name somebody gave it, else its id in the catalogue, else the file of
 * its model. A lamp gives light here only when it does there.
 */
export function pieceIs(p) {
  const file = String(p.model || '')
      .split('/')
      .pop()
      .replace(/\.\w+$/, ''),
    id = p.catalog.split('#').pop();
  for (const text of [p.name, id, file]) {
    const t = wordsOf(text),
      hit = t && PIECES.find(([re]) => re.test(t));
    if (!hit) continue;
    const [, kind, room] = hit;
    return LAMPS.includes(kind) && p.sort !== 'light' ? { kind: null, room, layer: 'lights' } : { kind, room };
  }
  return p.sort === 'light' ? { kind: 'light', room: null } : { kind: null, room: null };
}

const SLIDES = words(
    'sliding|slides?|sliders?|slider|pocket|(de )?correr|corredica|coulissante?s?|corredera|galandage|garage|overhead|roller',
  ),
  FOLDS = words('fold(ing)?|bi ?fold|accordion|concertina|camarao|sanfonada|pliante|plegable'),
  PIVOTS = words('pivot(ing|ante)?|revolving|giratoria'),
  NO_DOOR = words(
    'door ?way|opening|open frame|empty( frame)?|door frame|arch(way)?|vao|arco|passagem|ouverture|encadrement',
  ),
  DOOR = words('doors?|gates?|portas?|portao|portes?|puertas?|portail|doorway|archway'),
  WINDOW = words('windows?|janelas?|fenetres?|ventanas?|vitro|basculante|skylight|velux|shutters?|blinds?'),
  FIXED = words('fixed|fixo|fixa|fixe|shop|vitrine|picture window'),
  GLASS = words('glass|glazed|vidro|vidraca|vitree?|verre|cristal|patio|french|window'),
  names = p => wordsOf([p.name, p.catalog.split('#').pop()].join(' '));

/** What the words of a door or a window say: { door, window, fixed, glass, opens }. */
export function openingIs(p) {
  const t = names(p);
  return {
    door: DOOR.test(t),
    window: WINDOW.test(t),
    fixed: FIXED.test(t),
    glass: GLASS.test(t),
    opens: PIVOTS.test(t)
      ? 'pivot'
      : FOLDS.test(t)
        ? 'fold'
        : SLIDES.test(t)
          ? 'slide'
          : NO_DOOR.test(t)
            ? 'none'
            : null,
  };
}

/** [words, room]: what a room is by its name. The room is a key of ROOM_TYPE and, in the pages, of `roomNames`. */
const ROOMS = [
  [
    '(bath|shower|rest|wash|powder) ?rooms?|bath|shower|wc|toilets?|lavabo|banheiros?|banho|bwc|salle (de|d) (bains?|eau)|bano|en ?suite bath(room)?',
    'bathroom',
  ],
  ['laundry( room)?|lavanderia|area de servico|utility( room)?|buanderie|lavadero', 'laundry'],
  ['kitchen|kitchenette|cozinha|copa|cuisine|cocina', 'kitchen'],
  ['pantry|despensa|storage|store( room)?|deposito|box|cellier|larder', 'pantry'],
  ['garage|car ?port|garagem|parking|cochera', 'garage'],
  ['closet|walk in|dressing|vestiaire', 'closet'],
  ['bed ?rooms?|quartos?|suite|dorms?|dormitorio|chambre|habitacion|nursery|kids( room)?|guest( room)?', 'bedroom'],
  ['office|study|escritorio|home office|bureau|library|biblioteca', 'office'],
  [
    'hall ?way|hall|corridor|corredor|circulacao|entry|entrance|entrada|foyer|vestibule?|landing|stairs?|escada|couloir|entree|passage|pasillo',
    'hallway',
  ],
  ['terrace|terraco|patio|balcony|varanda|sacada|deck|porch|loggia|terrasse|balcon|terraza', 'terrace'],
  ['garden|jardim|yard|quintal|lawn|gramado|pool|piscina|jardin', 'garden'],
  ['dining( room)?|sala de jantar|jantar|salle a manger|comedor', 'dining'],
  ['living( room)?|lounge|sala|estar|family( room)?|tv( room)?|salon|sejour|great room|gourmet', 'living'],
].map(([list, room]) => [words(list), room]);
/** The type of area each room is. */
export const ROOM_TYPE = {
  bathroom: 'bathroom',
  laundry: 'service',
  kitchen: 'living',
  pantry: 'service',
  garage: 'garage',
  closet: 'private',
  bedroom: 'private',
  office: 'private',
  hallway: 'circulation',
  terrace: 'outdoor',
  garden: 'outdoor',
  dining: 'living',
  living: 'living',
  livingDining: 'living',
  livingKitchen: 'living',
  room: 'living',
};
export function roomIs(name) {
  const t = wordsOf(name),
    hit = t && ROOMS.find(([re]) => re.test(t));
  return hit ? hit[1] : null;
}
