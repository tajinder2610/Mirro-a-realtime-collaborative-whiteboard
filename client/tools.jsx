import React, { useState } from 'react';
import * as Y from 'yjs';
import { toSvg } from './svg.js';

const save = (href, name) => Object.assign(document.createElement('a'), { href, download: name }).click();
const TEMPLATES = { retro: ['Went well', 'To improve', 'Action items'], journey: ['Discover', 'Consider', 'Sign up', 'Use', 'Return'] };

export function Tools({ map, change, centre, edit }) {
  const [listening, setListening] = useState(false);
  const add = o => map.set(crypto.randomUUID(), new Y.Map(Object.entries(o)));
  const download = async kind => {
    const { svg, width, height } = toSvg([...map].map(([id, o]) => [id, o.toJSON()]));
    const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    if (kind === 'svg') return save(url, 'board.svg');
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 4096 / Math.max(width, height));
    const c = Object.assign(document.createElement('canvas'), { width: width * k, height: height * k });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const png = c.toDataURL('image/png');
    if (kind === 'png') return save(png, 'board.png');
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF({ unit: 'px', format: [c.width, c.height], orientation: c.width > c.height ? 'l' : 'p' });
    pdf.addImage(png, 'PNG', 0, 0, c.width, c.height);
    pdf.save('board.pdf');
  };
  const template = name => change(() => {
    const p = centre();
    TEMPLATES[name].forEach((text, i) => add({ type: 'frame', x: p.x + (i - TEMPLATES[name].length / 2) * 260, y: p.y - 250, w: 240, h: 500, text }));
  });
  const voice = () => {
    const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Speech) return alert('Voice notes need Chrome');
    const r = new Speech();
    r.onresult = e => change(() => { const p = centre(); add({ type: 'sticky', x: p.x - 80, y: p.y - 60, w: 160, h: 120, text: e.results[0][0].transcript }); });
    r.onend = () => setListening(false);
    r.onerror = e => alert('Voice error: ' + e.error);
    setListening(true);
    r.start();
  };
  return <>
    {['png', 'svg', 'pdf'].map(k => <button key={k} onClick={() => download(k).catch(e => alert(e.message))}>Export {k.toUpperCase()}</button>)}
    {edit && <>
      {Object.keys(TEMPLATES).map(t => <button key={t} onClick={() => template(t)}>{t} template</button>)}
      <button onClick={voice} disabled={listening}>{listening ? 'Listening...' : 'Voice note'}</button>
    </>}
  </>;
}
