/**
 * Texts of the player's menu in other languages (REQ-PLY-175). The English text is the key, so the
 * menu is written in English in the code and a missing translation shows as English.
 *
 * Not translated: the statistics panel (abbreviations and units), names that come from the camera,
 * and the event labels over the picture.
 */

const ko = {
  'Statistics': '통계', 'Network State': '네트워크 상태', 'FullScreen': '전체 화면', 'Controls': '재생 컨트롤', 'Channel': '채널',
  'Minimap': '미니맵', 'Show bestshot': '베스트샷 표시', 'Save diagnostics': '진단 기록 저장', 'Dewarp': '왜곡 보정', 'Original': '원본', 'Panorama': '파노라마',
  'Double Panorama': '이중 파노라마', 'Quad': '4분할', 'Rotate': '회전', 'Hemisphere': '반구', 'Audio': '오디오', 'On/Off': '켜기/끄기',
  'Volume': '볼륨', 'Onvif Event': 'ONVIF 이벤트', 'Object Detection': '객체 감지', 'Motion Detection': '움직임 감지',
  'Fire Detection': '화재 감지', 'Digital Input': '디지털 입력', 'Relay': '릴레이', 'Audio Detection': '소리 감지', 'Smoke': '연기',
  'Fire': '불', 'Early Fire Detection': '조기 화재 감지', 'Coordinate': '온도 위치', 'Difference': '온도 차이', 'Temperature': '온도',
  '{n} seconds': '{n}초', 'On': '켜짐', 'Off': '꺼짐', 'Not available': '사용할 수 없음', 'Player menu': '플레이어 메뉴', 'Video': '영상',
  'Video, channel {n}': '영상, 채널 {n}', 'Network: {state}': '네트워크: {state}', 'poor': '나쁨', 'fair': '보통', 'good': '좋음',
  'very good': '매우 좋음', 'excellent': '최상', 'Connection lost. Connecting again.': '연결이 끊겼습니다. 다시 연결합니다.',
  'Playing again.': '다시 재생합니다.', 'The connection could not be restored.': '다시 연결하지 못했습니다.'
};
export type Text = keyof typeof ko;
type Texts = Record<Text, string>;

const ja: Texts = {
  'Statistics': '統計', 'Network State': 'ネットワーク状態', 'FullScreen': '全画面', 'Controls': '再生コントロール', 'Channel': 'チャンネル',
  'Minimap': 'ミニマップ', 'Show bestshot': 'ベストショットを表示', 'Save diagnostics': '診断情報を保存', 'Dewarp': '歪み補正', 'Original': '元の映像', 'Panorama': 'パノラマ',
  'Double Panorama': 'ダブルパノラマ', 'Quad': '4分割', 'Rotate': '回転', 'Hemisphere': '半球', 'Audio': '音声', 'On/Off': 'オン/オフ',
  'Volume': '音量', 'Onvif Event': 'ONVIFイベント', 'Object Detection': '物体検知', 'Motion Detection': '動体検知',
  'Fire Detection': '火災検知', 'Digital Input': 'デジタル入力', 'Relay': 'リレー', 'Audio Detection': '音声検知', 'Smoke': '煙',
  'Fire': '火', 'Early Fire Detection': '早期火災検知', 'Coordinate': '温度の位置', 'Difference': '温度差', 'Temperature': '温度',
  '{n} seconds': '{n}秒', 'On': 'オン', 'Off': 'オフ', 'Not available': '利用できません', 'Player menu': 'プレーヤーメニュー', 'Video': '映像',
  'Video, channel {n}': '映像、チャンネル {n}', 'Network: {state}': 'ネットワーク: {state}', 'poor': '悪い', 'fair': '普通', 'good': '良い',
  'very good': 'とても良い', 'excellent': '最良', 'Connection lost. Connecting again.': '接続が切れました。再接続しています。',
  'Playing again.': '再生を再開しました。', 'The connection could not be restored.': '再接続できませんでした。'
};

const zhCN: Texts = {
  'Statistics': '统计信息', 'Network State': '网络状态', 'FullScreen': '全屏', 'Controls': '播放控件', 'Channel': '通道',
  'Minimap': '小地图', 'Show bestshot': '显示最佳抓拍', 'Save diagnostics': '保存诊断信息', 'Dewarp': '畸变校正', 'Original': '原始画面', 'Panorama': '全景',
  'Double Panorama': '双全景', 'Quad': '四画面', 'Rotate': '旋转', 'Hemisphere': '半球', 'Audio': '音频', 'On/Off': '开/关',
  'Volume': '音量', 'Onvif Event': 'ONVIF 事件', 'Object Detection': '目标检测', 'Motion Detection': '移动侦测',
  'Fire Detection': '火灾检测', 'Digital Input': '数字输入', 'Relay': '继电器', 'Audio Detection': '声音检测', 'Smoke': '烟雾',
  'Fire': '火焰', 'Early Fire Detection': '早期火灾检测', 'Coordinate': '温度位置', 'Difference': '温差', 'Temperature': '温度',
  '{n} seconds': '{n} 秒', 'On': '开', 'Off': '关', 'Not available': '不可用', 'Player menu': '播放器菜单', 'Video': '视频',
  'Video, channel {n}': '视频，通道 {n}', 'Network: {state}': '网络：{state}', 'poor': '差', 'fair': '一般', 'good': '良好',
  'very good': '很好', 'excellent': '极好', 'Connection lost. Connecting again.': '连接已断开，正在重新连接。',
  'Playing again.': '已恢复播放。', 'The connection could not be restored.': '无法恢复连接。'
};

const zhTW: Texts = {
  'Statistics': '統計資訊', 'Network State': '網路狀態', 'FullScreen': '全螢幕', 'Controls': '播放控制項', 'Channel': '頻道',
  'Minimap': '小地圖', 'Show bestshot': '顯示最佳截圖', 'Save diagnostics': '儲存診斷資訊', 'Dewarp': '變形校正', 'Original': '原始畫面', 'Panorama': '全景',
  'Double Panorama': '雙全景', 'Quad': '四分割', 'Rotate': '旋轉', 'Hemisphere': '半球', 'Audio': '音訊', 'On/Off': '開/關',
  'Volume': '音量', 'Onvif Event': 'ONVIF 事件', 'Object Detection': '物件偵測', 'Motion Detection': '移動偵測',
  'Fire Detection': '火災偵測', 'Digital Input': '數位輸入', 'Relay': '繼電器', 'Audio Detection': '聲音偵測', 'Smoke': '煙霧',
  'Fire': '火焰', 'Early Fire Detection': '早期火災偵測', 'Coordinate': '溫度位置', 'Difference': '溫差', 'Temperature': '溫度',
  '{n} seconds': '{n} 秒', 'On': '開', 'Off': '關', 'Not available': '無法使用', 'Player menu': '播放器選單', 'Video': '影像',
  'Video, channel {n}': '影像，頻道 {n}', 'Network: {state}': '網路：{state}', 'poor': '差', 'fair': '普通', 'good': '良好',
  'very good': '很好', 'excellent': '極佳', 'Connection lost. Connecting again.': '連線中斷，正在重新連線。',
  'Playing again.': '已恢復播放。', 'The connection could not be restored.': '無法恢復連線。'
};

const es: Texts = {
  'Statistics': 'Estadísticas', 'Network State': 'Estado de la red', 'FullScreen': 'Pantalla completa', 'Controls': 'Controles', 'Channel': 'Canal',
  'Minimap': 'Minimapa', 'Show bestshot': 'Mostrar mejor captura', 'Save diagnostics': 'Guardar diagnóstico', 'Dewarp': 'Corregir distorsión', 'Original': 'Original', 'Panorama': 'Panorámica',
  'Double Panorama': 'Panorámica doble', 'Quad': 'Cuatro vistas', 'Rotate': 'Rotar', 'Hemisphere': 'Hemisferio', 'Audio': 'Audio', 'On/Off': 'Activar/Desactivar',
  'Volume': 'Volumen', 'Onvif Event': 'Evento ONVIF', 'Object Detection': 'Detección de objetos', 'Motion Detection': 'Detección de movimiento',
  'Fire Detection': 'Detección de incendio', 'Digital Input': 'Entrada digital', 'Relay': 'Relé', 'Audio Detection': 'Detección de audio', 'Smoke': 'Humo',
  'Fire': 'Fuego', 'Early Fire Detection': 'Detección temprana de incendio', 'Coordinate': 'Punto de temperatura', 'Difference': 'Diferencia de temperatura', 'Temperature': 'Temperatura',
  '{n} seconds': '{n} segundos', 'On': 'Activado', 'Off': 'Desactivado', 'Not available': 'No disponible', 'Player menu': 'Menú del reproductor', 'Video': 'Vídeo',
  'Video, channel {n}': 'Vídeo, canal {n}', 'Network: {state}': 'Red: {state}', 'poor': 'mala', 'fair': 'regular', 'good': 'buena',
  'very good': 'muy buena', 'excellent': 'excelente', 'Connection lost. Connecting again.': 'Se perdió la conexión. Conectando de nuevo.',
  'Playing again.': 'Reproduciendo de nuevo.', 'The connection could not be restored.': 'No se pudo restablecer la conexión.'
};

const fr: Texts = {
  'Statistics': 'Statistiques', 'Network State': 'État du réseau', 'FullScreen': 'Plein écran', 'Controls': 'Commandes', 'Channel': 'Canal',
  'Minimap': 'Mini-carte', 'Show bestshot': 'Afficher la meilleure capture', 'Save diagnostics': 'Enregistrer le diagnostic', 'Dewarp': 'Corriger la distorsion', 'Original': 'Original', 'Panorama': 'Panorama',
  'Double Panorama': 'Double panorama', 'Quad': 'Quatre vues', 'Rotate': 'Rotation', 'Hemisphere': 'Hémisphère', 'Audio': 'Audio', 'On/Off': 'Activer/Désactiver',
  'Volume': 'Volume', 'Onvif Event': 'Événement ONVIF', 'Object Detection': 'Détection d’objets', 'Motion Detection': 'Détection de mouvement',
  'Fire Detection': 'Détection d’incendie', 'Digital Input': 'Entrée numérique', 'Relay': 'Relais', 'Audio Detection': 'Détection audio', 'Smoke': 'Fumée',
  'Fire': 'Feu', 'Early Fire Detection': 'Détection précoce d’incendie', 'Coordinate': 'Point de température', 'Difference': 'Écart de température', 'Temperature': 'Température',
  '{n} seconds': '{n} secondes', 'On': 'Activé', 'Off': 'Désactivé', 'Not available': 'Non disponible', 'Player menu': 'Menu du lecteur', 'Video': 'Vidéo',
  'Video, channel {n}': 'Vidéo, canal {n}', 'Network: {state}': 'Réseau : {state}', 'poor': 'mauvais', 'fair': 'moyen', 'good': 'bon',
  'very good': 'très bon', 'excellent': 'excellent', 'Connection lost. Connecting again.': 'Connexion perdue. Nouvelle connexion en cours.',
  'Playing again.': 'La lecture a repris.', 'The connection could not be restored.': 'La connexion n’a pas pu être rétablie.'
};

const de: Texts = {
  'Statistics': 'Statistik', 'Network State': 'Netzwerkstatus', 'FullScreen': 'Vollbild', 'Controls': 'Bedienelemente', 'Channel': 'Kanal',
  'Minimap': 'Übersichtskarte', 'Show bestshot': 'Bestshot anzeigen', 'Save diagnostics': 'Diagnose speichern', 'Dewarp': 'Entzerren', 'Original': 'Original', 'Panorama': 'Panorama',
  'Double Panorama': 'Doppelpanorama', 'Quad': 'Vier Ansichten', 'Rotate': 'Drehen', 'Hemisphere': 'Halbkugel', 'Audio': 'Ton', 'On/Off': 'Ein/Aus',
  'Volume': 'Lautstärke', 'Onvif Event': 'ONVIF-Ereignis', 'Object Detection': 'Objekterkennung', 'Motion Detection': 'Bewegungserkennung',
  'Fire Detection': 'Branderkennung', 'Digital Input': 'Digitaleingang', 'Relay': 'Relais', 'Audio Detection': 'Geräuscherkennung', 'Smoke': 'Rauch',
  'Fire': 'Feuer', 'Early Fire Detection': 'Brandfrüherkennung', 'Coordinate': 'Temperaturpunkt', 'Difference': 'Temperaturunterschied', 'Temperature': 'Temperatur',
  '{n} seconds': '{n} Sekunden', 'On': 'Ein', 'Off': 'Aus', 'Not available': 'Nicht verfügbar', 'Player menu': 'Player-Menü', 'Video': 'Video',
  'Video, channel {n}': 'Video, Kanal {n}', 'Network: {state}': 'Netzwerk: {state}', 'poor': 'schlecht', 'fair': 'mäßig', 'good': 'gut',
  'very good': 'sehr gut', 'excellent': 'ausgezeichnet', 'Connection lost. Connecting again.': 'Verbindung unterbrochen. Es wird neu verbunden.',
  'Playing again.': 'Die Wiedergabe läuft wieder.', 'The connection could not be restored.': 'Die Verbindung konnte nicht wiederhergestellt werden.'
};

const pt: Texts = {
  'Statistics': 'Estatísticas', 'Network State': 'Estado da rede', 'FullScreen': 'Tela cheia', 'Controls': 'Controles', 'Channel': 'Canal',
  'Minimap': 'Minimapa', 'Show bestshot': 'Mostrar melhor captura', 'Save diagnostics': 'Salvar diagnóstico', 'Dewarp': 'Corrigir distorção', 'Original': 'Original', 'Panorama': 'Panorama',
  'Double Panorama': 'Panorama duplo', 'Quad': 'Quatro vistas', 'Rotate': 'Girar', 'Hemisphere': 'Hemisfério', 'Audio': 'Áudio', 'On/Off': 'Ligar/Desligar',
  'Volume': 'Volume', 'Onvif Event': 'Evento ONVIF', 'Object Detection': 'Detecção de objetos', 'Motion Detection': 'Detecção de movimento',
  'Fire Detection': 'Detecção de incêndio', 'Digital Input': 'Entrada digital', 'Relay': 'Relé', 'Audio Detection': 'Detecção de áudio', 'Smoke': 'Fumaça',
  'Fire': 'Fogo', 'Early Fire Detection': 'Detecção precoce de incêndio', 'Coordinate': 'Ponto de temperatura', 'Difference': 'Diferença de temperatura', 'Temperature': 'Temperatura',
  '{n} seconds': '{n} segundos', 'On': 'Ligado', 'Off': 'Desligado', 'Not available': 'Não disponível', 'Player menu': 'Menu do player', 'Video': 'Vídeo',
  'Video, channel {n}': 'Vídeo, canal {n}', 'Network: {state}': 'Rede: {state}', 'poor': 'ruim', 'fair': 'regular', 'good': 'boa',
  'very good': 'muito boa', 'excellent': 'excelente', 'Connection lost. Connecting again.': 'Conexão perdida. Conectando novamente.',
  'Playing again.': 'Reproduzindo novamente.', 'The connection could not be restored.': 'Não foi possível restabelecer a conexão.'
};

const TABLES: Record<string, Texts> = { ko, ja, 'zh-cn': zhCN, 'zh-tw': zhTW, es, fr, de, pt };

/** The table for a language tag such as `ko-KR`, `zh-Hant-TW` or `pt_BR`; null: English. */
export function textsFor(tag: string | null | undefined): Texts | null {
  const [base, ...rest] = (tag ?? '').toLowerCase().split(/[-_]/);
  const name = base === 'zh' ? (rest.some((part) => ['hant', 'tw', 'hk', 'mo'].includes(part)) ? 'zh-tw' : 'zh-cn') : base;
  return Object.keys(TABLES).includes(name) ? TABLES[name] : null;
}

/** `text` in the language of `element`: its own `lang`, or that of what it is in, as everywhere in HTML. */
export function translate(element: Element, text: Text, values: Record<string, string | number> = {}): string {
  // Through a shadow root, which closest() does not leave.
  let holder: Element | null = element;
  while (holder !== null && holder.closest('[lang]') === null) holder = (holder.getRootNode() as Partial<ShadowRoot>).host ?? null;
  const translated = textsFor(holder?.closest('[lang]')?.getAttribute('lang'))?.[text] ?? text;
  return translated.replace(/\{(\w+)\}/g, (all, name: string) => String(values[name] ?? all));
}

export const isText = (text: string): text is Text => Object.keys(ko).includes(text);
