import './packet-workspace.css';
import './studio.css';
import {fictionalProviderControl, providerWorkspaceRequest} from './deepseek-review.ts';
import {ProviderWorkspace} from './provider-workspace.ts';

const intake = document.querySelector<HTMLFormElement>('#intake')!;
const host = document.querySelector<HTMLElement>('#workspace')!;
const status = document.querySelector<HTMLElement>('#status')!;
const archive = document.querySelector<HTMLInputElement>('#archive')!;
const sampleButton = document.querySelector<HTMLButtonElement>('#fictional')!;
let workspace: ProviderWorkspace | undefined;
let intakeBusy = false;

function redraw() {
  host.innerHTML = workspace?.render() ?? '';
}
function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], {type:name.endsWith('.svg')?'image/svg+xml':'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function open(result: ConstructorParameters<typeof ProviderWorkspace>[0]) {
  workspace?.dispose();
  workspace = new ProviderWorkspace(result, redraw, download, open);
  redraw();
}
async function handleIntake(load: () => Promise<ConstructorParameters<typeof ProviderWorkspace>[0]>) {
  if (intakeBusy) return;
  intakeBusy = true;
  intake.inert = true;
  host.inert = true;
  status.textContent = 'Reading and checking plan inputs…';
  try {
    open(await load());
    status.textContent = '';
    host.scrollIntoView({block:'start'});
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : 'Could not open the plan.';
  } finally {
    intake.inert = false;
    host.inert = false;
    intakeBusy = false;
  }
}
function encode(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',',2)[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

intake.addEventListener('submit', event => {
  event.preventDefault();
  const fields = new FormData(intake);
  void handleIntake(async () => {
    const [original, dimensioned, brief] = await Promise.all([
      encode(fields.get('original') as File), encode(fields.get('dimensioned') as File),
      (fields.get('brief') as File).text(),
    ]);
    return providerWorkspaceRequest('prepare', {original, dimensioned, brief, sameFrame:fields.has('sameFrame')});
  });
});
sampleButton.addEventListener('click', async () => {
  sampleButton.disabled = true;
  try {
    const packet = await fictionalProviderControl();
    for (const name of ['original', 'dimensioned', 'brief'] as const) {
      const transfer = new DataTransfer();
      const isBrief = name === 'brief';
      const contents = isBrief ? packet.brief : Uint8Array.from(atob(packet[name]), character => character.charCodeAt(0));
      transfer.items.add(new File([contents], isBrief ? 'synthetic-geometry.json' : `synthetic-${name}.png`, {
        type:isBrief ? 'application/json' : 'image/png',
      }));
      intake.querySelector<HTMLInputElement>(`[name="${name}"]`)!.files = transfer.files;
    }
    intake.querySelector<HTMLInputElement>('[name="sameFrame"]')!.checked = true;
    status.textContent = 'Synthetic packet loaded. Select Prepare plan to continue.';
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : 'Could not load the synthetic packet.';
  } finally {
    sampleButton.disabled = false;
  }
});
archive.addEventListener('change', () => {
  const file = archive.files?.[0];
  archive.value = '';
  if (file) void handleIntake(async () => providerWorkspaceRequest('reopen', JSON.parse(await file.text())));
});
host.addEventListener('click', event => {
  const button = (event.target as Element).closest<HTMLElement | SVGElement>('[data-provider]');
  if (button) void workspace?.action(button, host.querySelector<HTMLInputElement>('#provider-authorize')?.checked === true);
});
host.addEventListener('pointerdown', event => workspace?.down(event));
host.addEventListener('pointermove', event => workspace?.pointerMove(event));
host.addEventListener('pointerup', event => void workspace?.up(event));
host.addEventListener('pointercancel', () => workspace?.cancel());

const mode = document.querySelector('#mode')!;
try {
  const reply = await fetch('/api/function2/workspace/status');
  const info = await reply.json();
  mode.textContent = info.mode === 'deepseek'
    ? 'Live mode. Authorizing generation sends both plan images, the geometry JSON and the sample catalog to DeepSeek.'
    : 'Offline mode. Upload a plan to inspect it, or use the synthetic sample to try generation.';
} catch {
  mode.textContent = 'The local workspace service is unavailable.';
}
