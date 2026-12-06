const el = id => document.getElementById(id);
const form = el('run-form');
const phase = (message, failed = false) => {
  el('status').textContent = message;
  el('status').classList.toggle('error', failed);
};
let active = false;
let pdfUrl;
function busy(value) {
  active = value;
  for (const input of form.elements) input.disabled = value;
}
const sourceIds = ['original', 'dimensioned', 'brief'];
function clearResults() {
  el('findings').replaceChildren();
  el('findings').hidden = true;
  el('identity').hidden = true;
  el('pdf').hidden = true;
  if (pdfUrl) {
    el('pdf').querySelector('iframe').removeAttribute('src');
    el('pdf').querySelector('a').removeAttribute('href');
    URL.revokeObjectURL(pdfUrl);
    pdfUrl = undefined;
  }
}

const dataUrl = file => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',', 2)[1]);
  reader.onerror = () => reject(Error('A visual file could not be read.'));
  reader.readAsDataURL(file);
});

function output(data) {
  if (data.phase) { phase(data.phase); return; }
  if (!data.result) throw Error('The local server returned an unexpected result.');
  const {result, provenance} = data;
  phase(`${result.showable.length} accepted · ${result.geometryPassed.length} passed the implemented geometry checks`);
  for (const finding of [...result.diagnostics, ...result.issues]) {
    const row = document.createElement('li');
    row.className = 'diagnostic';
    row.textContent = [finding.candidateId, finding.code ?? finding.type, finding.detail].filter(Boolean).join(' · ');
    el('findings').append(row);
  }
  for (const layout of result.showable) {
    for (const finding of layout.findings ?? []) {
      const row = document.createElement('li');
      row.textContent = layout.id + ' · ' + finding;
      el('findings').append(row);
    }
  }
  el('findings').hidden = !el('findings').children.length;
  el('hashes').replaceChildren();
  for (const [name, value] of Object.entries(provenance)) {
    const row = document.createElement('p'), hash = document.createElement('code');
    hash.textContent = value;
    row.append(name + ' ', hash);
    el('hashes').append(row);
  }
  el('identity').hidden = false;
  if (data.pdfBase64 && result.showable.length) {
    pdfUrl = URL.createObjectURL(new Blob([Uint8Array.from(atob(data.pdfBase64), c => c.charCodeAt(0))], {type:'application/pdf'}));
    el('pdf').querySelector('iframe').src = pdfUrl;
    el('pdf').querySelector('a').href = pdfUrl;
    el('pdf').hidden = false;
  }
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (active) return;
  clearResults();
  const [original, dimensioned, brief] = sourceIds.map(id => el(id).files[0]);
  if (!original || !dimensioned || !brief) { phase('Choose all three input files.', true); return; }
  if (original.size > 8*1024*1024 || dimensioned.size > 8*1024*1024 || brief.size > 512000) {
    phase('An input exceeds the displayed file size limit.', true); return;
  }
  busy(true);
  phase('Reading local files');
  try {
    const body = {
      original:await dataUrl(original), dimensioned:await dataUrl(dimensioned), brief:await brief.text(),
      sameFrame:el('same-frame').checked, mode:el('mode').value,
      authorizeLive:el('authorize-live').checked, scenario:el('mode').value === 'mock' ? el('scenario').value : 'success',
    };
    const reply = await fetch('/api/function2/manual/run',{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if (!reply.ok || !reply.body) throw Error((await reply.json()).error ?? 'Local request failed.');
    const reader = reply.body.pipeThrough(new TextDecoderStream()).getReader();
    let pending = '', complete = false;
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      pending += part.value;
      let newline;
      while ((newline = pending.indexOf('\n')) >= 0) {
        const data = JSON.parse(pending.slice(0,newline));
        pending = pending.slice(newline+1);
        if (data.error) { await reader.cancel(); throw Error(data.error); }
        output(data);
        if (data.result) complete = true;
      }
    }
    if (!complete) throw Error('The connection closed before the local run finished.');
  } catch (error) { phase(error.message, true); }
  finally { busy(false); el('authorize-live').checked = false; }
});

async function loadSample(bedroom) {
  if (active) return;
  clearResults();
  busy(true);
  try {
    const reply = await fetch('/api/function2/manual/sample'+(bedroom ? '?fixture=bedroom' : ''),{credentials:'omit'});
    if (!reply.ok) throw Error('Synthetic sample unavailable.');
    const sample = await reply.json();
    const suffix=sample.visualType==='application/pdf' ? 'pdf' : 'png';
    for (const [field, filename] of [['original',`1_raw_floor_plan.${suffix}`],['dimensioned',`2_dimensioned_floor_plan.${suffix}`],['brief','3_plan_brief.json']]) {
      const data = field === 'brief' ? sample[field] : Uint8Array.from(atob(sample[field]), c=>c.charCodeAt(0));
      const files = new DataTransfer();
      files.items.add(new File([data],filename,{type:field === 'brief' ? 'application/json' : sample.visualType}));
      el(field).files = files.files;
    }
    el('same-frame').checked = true;
    el('mode').value = 'mock'; el('mode').dispatchEvent(new Event('change')); el('authorize-live').checked = false;
    phase('Synthetic sample loaded. Select Run.');
  } catch (error) { phase(error.message,true); }
  finally { busy(false); }
}
el('sample').addEventListener('click',()=>void loadSample(false));
el('sample-bedroom').addEventListener('click',()=>void loadSample(true));
el('mode-control').hidden = document.querySelector('main').dataset.live !== 'true';
el('mode').addEventListener('change', () => {
  el('live-control').hidden = el('mode').value !== 'live';
  el('scenario-control').hidden = el('mode').value === 'live';
});
