/** The elements of the statistics panel. `RTSPOverWebSocket.ts` writes the values into the returned parts. */

const SVG = 'http://www.w3.org/2000/svg';

function make(tag: 'div' | 'span', className = '', ...children: Element[]): HTMLElement {
  const element = document.createElement(tag);
  if (className !== '') element.className = className;
  element.append(...children);
  return element;
}

const value = (): HTMLElement => make('span', 'stat-value');

/** Name on the left, content on the right. */
function row(name: string, accent: string, content: Element): HTMLElement {
  const label = make('span', `stat-label accent-${accent}`);
  label.textContent = name;
  return make('div', '', label, content);
}

/** A line chart: `svg` for the page, `line` for its points. */
function chart(className: string): { svg: SVGSVGElement; line: SVGPolylineElement } {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', `stat-chart ${className}`);
  svg.setAttribute('viewBox', '0 0 100 20');
  svg.setAttribute('preserveAspectRatio', 'none');
  const line = document.createElementNS(SVG, 'polyline');
  svg.appendChild(line);
  return { svg, line };
}

const column = (...children: Element[]): HTMLElement => make('span', 'stat-value stat-graph-column', ...children);

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- the parts are the type
export function buildStatisticsPanel() {
  const [resolution, position, ratio, videoCodec, audioCodec, fps, frames, rateAvg, rateTotal, drops, chunk] = Array.from({ length: 11 }, value);
  const [videoRecv, videoTotal, audioRecv, audioTotal, latency, received, receivedTotal, timestamp, timestampInterval] = Array.from({ length: 9 }, value);
  const fpsChart = chart('chart-mint stat-chart-sm');
  const rateChart = chart('chart-amber');
  const videoChart = chart('chart-blue');
  const audioChart = chart('chart-blue');
  const networkChart = chart('stat-chart-sm');
  const dropsGraph = make('span', 'stat-graph stat-graph-sm');
  const bufferGraph = make('span', 'stat-graph stat-graph-sm');
  const networkDot = make('span', 'network-dot');
  const networkText = make('span');

  const panel = make(
    'div', '',
    row('Network', 'cyan', column(make('span', 'network-label-row', networkDot, networkText), networkChart.svg)),
    row('Res', 'cyan', resolution),
    row('Pos', 'cyan', position),
    row('Ratio', 'cyan', ratio),
    row('Codec', 'mint', make('span', 'stat-values', videoCodec, audioCodec)),
    row('Frames', 'amber', frames),
    row('Rate', 'amber', column(make('span', 'stat-values stat-values-sm', rateAvg, rateTotal), rateChart.svg)),
    row('FPS', 'mint', column(fps, fpsChart.svg)),
    row('Drops', 'amber', column(drops, dropsGraph)),
    row('Video RTP', 'blue', column(make('span', 'stat-values stat-values-sm', videoRecv, videoTotal), videoChart.svg)),
    row('Audio RTP', 'blue', column(make('span', 'stat-values stat-values-sm', audioRecv, audioTotal), audioChart.svg)),
    row('Latency', 'pink', column(latency, bufferGraph)),
    row('Chunk', 'pink', chunk),
    row('Received', 'pink', make('span', 'stat-values', received, receivedTotal)),
    row('Timestamp', 'slate', make('span', 'stat-values', timestamp, timestampInterval))
  );
  panel.setAttribute('class', 'statistics');

  // A panel of its own, closed at first: the length of this text changes with every event, and as a row it made the
  // whole panel jump.
  const toggle = make('div', 'statistics-data-toggle');
  toggle.textContent = 'Data ▸';
  const data = make('div', 'statistics-data-content');
  const dataPanel = make('div', 'statistics-data', toggle, data);
  toggle.addEventListener('click', () => {
    toggle.textContent = dataPanel.classList.toggle('expanded') ? 'Data ▾' : 'Data ▸';
  });

  return {
    group: make('div', 'statistics-group', panel, dataPanel),
    panel,
    parts: {
      resolutionElement: resolution, positionElement: position, ratioElement: ratio, videoCodecElement: videoCodec, audioCodecElement: audioCodec,
      frameElement: fps, framesElement: frames, rateAvgElement: rateAvg, rateTotalElement: rateTotal, dropsElement: drops,
      videoRtpRecvElement: videoRecv, videoRtpTotalRecvElement: videoTotal, audioRtpRecvElement: audioRecv, audioRtpTotalRecvElement: audioTotal,
      latencyElement: latency, chunkElement: chunk, currentRecvElement: received, totalRecvElement: receivedTotal,
      timestampElement: timestamp, timestampIntervalElement: timestampInterval, dataElement: data,
      networkStatDotElement: networkDot, networkStatTextElement: networkText, networkVarianceChartElement: networkChart.line,
      fpsChartElement: fpsChart.line, bufferGraphElement: bufferGraph, videoRtpChartElement: videoChart.line, audioRtpChartElement: audioChart.line,
      rateChartElement: rateChart.line, dropsGraphElement: dropsGraph
    }
  };
}
