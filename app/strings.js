// Every visible word of the pages. English is the default; pt-BR ships built in.
// The language comes from ?lang=, then the house's `locale`, then the browser.

const en = {
  loading: 'Loading', noData: 'No data', live: 'Live', viewOnly: 'View only', reconnecting: 'Reconnecting', error: 'Error: ',
  dbError: 'Database error', thisDeviceOnly: 'Only on this device', scenariosNeedServer: 'Scenarios need the local server',
  asItIs: 'As it is', scenario: 'Scenario', close: 'Close', previous: 'Previous', next: 'Next', of: 'of',
  // 3D
  title3d: '3D', view: 'View', front: 'Front', open: 'No roof', low: 'Low walls', top: 'From above', plan: 'Plan',
  hint: 'Drag to orbit · pinch or scroll to zoom · tap a room', loadingModel: 'Loading the model…',
  theHouse: 'The house', tapRoom: 'Tap a room to see its photos and walk in.', whereFrom: 'Where each thing comes from',
  fromPlan: 'Walls, doors and windows: from the plan; change it there and it changes here.',
  fromRoom: 'Floor and ceiling height: from each room on the plan.', fromHouse: 'Fences, railings and gates: from house.json.',
  ceiling: 'ceiling', walkIn: 'Walk in', outside: 'See from outside', noPhoto: 'No photos.',
  // plan
  titlePlan: 'Plan', see3d: 'See in 3D', copyScenario: 'Copy scenario', aerial: 'Aerial photo', grid: 'Grid', outline: 'Outline',
  step: 'Step', zoomOut: 'Zoom out', zoomIn: 'Zoom in', fit: 'Fit', undo: 'Undo', addRoom: '+ Room', addDoor: '+ Door', addWindow: '+ Window',
  copy: 'Copy', copied: 'Copied', item: 'Item', nothingSelected: 'Nothing selected', onPlan: 'On the plan', doors: 'Doors', windows: 'Windows',
  offPlan: 'Off the plan', photos: 'Photos', done: 'Done', selectAndCopy: 'Select and copy',
  lot: 'Lot', rooms: 'rooms', withGarage: 'with the garage', reference: 'reference', usable: 'm² usable', built: 'built',
  lShaped: 'L-shaped', photo: 'photo', photosN: 'photos', putOnPlan: 'Put on the plan', takeOffPlan: 'Take off the plan', none: 'None', wholeWall: 'whole wall',
  duplicate: 'Duplicate', delete: 'Delete', confirmDelete: 'Confirm delete', opening: 'Opening', width: 'Width', length: 'Length', rotation: 'Rotation (°)',
  height: 'Height', rotate90: 'Rotate 90°', flipSide: 'Flip side', slideOther: 'Slide the other way', swapHinge: 'Swap the hinge',
  room: 'Room', wall: 'Wall', center: 'Center', sill: 'Sill', topEdge: 'Top', fullWall: 'Whole wall', noGlassBelow: 'No glass below',
  type: 'Type', floor: 'Floor', ceilingHeight: 'Ceiling height', name: 'Name', editPhotos: 'Edit photos', notes: 'Notes',
  saving: 'Saving', saved: 'Saved', saveError: 'Could not save: ', newRoom: 'New room', door: 'Door', windowOf: 'Window of {0}', copySuffix: ' (copy)',
  newScenarioPrompt: 'Name of the new scenario (a copy of the open one):', renovation: 'Renovation', photosOf: 'Photos of {0}', noRoom: 'No room',
  types: { living: 'Living', private: 'Private', bathroom: 'Bathroom', service: 'Service', circulation: 'Circulation', garage: 'Garage', outdoor: 'Outdoor', object: 'Object', door: 'Door', window: 'Window' },
  opens: { swing: 'Swing', slide: 'Sliding', pivot: 'Pivot', none: 'Doorway, no door' },
  walls: { 'x-': 'Left (lower x)', 'x+': 'Right (higher x)', 'y-': 'Front (lower y)', 'y+': 'Back (higher y)' },
};

const ptBR = {
  loading: 'Carregando', noData: 'Sem dados', live: 'Ao vivo', viewOnly: 'Só para ver', reconnecting: 'Reconectando', error: 'Erro: ',
  dbError: 'Erro no banco', thisDeviceOnly: 'Só neste aparelho', scenariosNeedServer: 'Cenários só com o servidor local',
  asItIs: 'Como é hoje', scenario: 'Cenário', close: 'Fechar', previous: 'Anterior', next: 'Próxima', of: 'de',
  title3d: '3D', view: 'Vista', front: 'Fachada', open: 'Sem telhado', low: 'Paredes baixas', top: 'De cima', plan: 'Planta',
  hint: 'Arraste para girar · dois dedos ou roda para aproximar · toque num cômodo', loadingModel: 'Carregando o modelo…',
  theHouse: 'A casa', tapRoom: 'Toque num cômodo para ver as fotos dele e entrar nele.', whereFrom: 'De onde vem cada coisa',
  fromPlan: 'Paredes, portas e janelas: da planta; mudou lá, muda aqui.',
  fromRoom: 'Piso e pé-direito: de cada cômodo na planta.', fromHouse: 'Muros, gradil e portão: do house.json.',
  ceiling: 'pé-direito', walkIn: 'Entrar', outside: 'Ver de fora', noPhoto: 'Sem foto.',
  titlePlan: 'Planta', see3d: 'Ver em 3D', copyScenario: 'Copiar cenário', aerial: 'Foto aérea', grid: 'Grade', outline: 'Contorno',
  step: 'Passo', zoomOut: 'Diminuir zoom', zoomIn: 'Aumentar zoom', fit: 'Ajustar', undo: 'Desfazer', addRoom: '+ Cômodo', addDoor: '+ Porta', addWindow: '+ Janela',
  copy: 'Copiar', copied: 'Copiado', item: 'Item', nothingSelected: 'Nada selecionado', onPlan: 'Na planta', doors: 'Portas', windows: 'Janelas',
  offPlan: 'Fora da planta', photos: 'Fotos', done: 'Pronto', selectAndCopy: 'Selecione e copie',
  lot: 'Lote', rooms: 'cômodos', withGarage: 'com a garagem', reference: 'referência', usable: 'm² úteis', built: 'construídos',
  lShaped: 'em L', photo: 'foto', photosN: 'fotos', putOnPlan: 'Pôr na planta', takeOffPlan: 'Tirar da planta', none: 'Nenhum', wholeWall: 'parede inteira',
  duplicate: 'Duplicar', delete: 'Excluir', confirmDelete: 'Confirmar exclusão', opening: 'Abertura', width: 'Largura', length: 'Comprimento', rotation: 'Giro (°)',
  height: 'Altura', rotate90: 'Girar 90°', flipSide: 'Virar o lado', slideOther: 'Correr pro outro lado', swapHinge: 'Trocar a dobradiça',
  room: 'Cômodo', wall: 'Parede', center: 'Centro', sill: 'Peitoril', topEdge: 'Topo', fullWall: 'Parede inteira', noGlassBelow: 'Sem vidro embaixo',
  type: 'Tipo', floor: 'Piso', ceilingHeight: 'Pé-direito', name: 'Nome', editPhotos: 'Editar fotos', notes: 'Obs.',
  saving: 'Salvando', saved: 'Salvo', saveError: 'Erro ao salvar: ', newRoom: 'Cômodo novo', door: 'Porta', windowOf: 'Janela de {0}', copySuffix: ' (cópia)',
  newScenarioPrompt: 'Nome do novo cenário (cópia do que está aberto):', renovation: 'Reforma', photosOf: 'Fotos de {0}', noRoom: 'Sem cômodo',
  types: { living: 'Social', private: 'Íntimo', bathroom: 'Banheiro', service: 'Serviço', circulation: 'Circulação', garage: 'Garagem', outdoor: 'Externo', object: 'Objeto', door: 'Porta', window: 'Janela' },
  opens: { swing: 'De abrir', slide: 'De correr', pivot: 'Pivotante', none: 'Vão sem porta' },
  walls: { 'x-': 'Esquerda (x menor)', 'x+': 'Direita (x maior)', 'y-': 'Frente (y menor)', 'y+': 'Fundo (y maior)' },
};

export const STRINGS = { en, 'pt-BR': ptBR };

/** 'pt-BR' or 'en': ?lang= first, then the house's `locale`, then the browser. */
export function pickLocale(house) {
  const want = new URLSearchParams(location.search).get('lang') || (house && house.locale) || navigator.language || 'en';
  return /^pt/i.test(want) ? 'pt-BR' : 'en';
}
export const stringsFor = locale => STRINGS[locale] || en;
/** Fills `{0}` in a string. */
export const fill = (s, ...v) => s.replace(/\{(\d)\}/g, (_, i) => v[i] ?? '');
/** Text of [data-t] elements and aria-label of [data-ta] elements. */
export function applyStrings(T, root = document) {
  for (const el of root.querySelectorAll('[data-t]')) el.textContent = T[el.dataset.t];
  for (const el of root.querySelectorAll('[data-ta]')) el.setAttribute('aria-label', T[el.dataset.ta]);
}
