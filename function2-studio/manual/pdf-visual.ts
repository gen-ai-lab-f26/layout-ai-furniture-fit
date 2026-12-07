import {createCanvas} from '@napi-rs/canvas';
import {fileURLToPath} from 'node:url';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';

const MAX_SIDE=2048;
const fontDir=fileURLToPath(new URL('../node_modules/pdfjs-dist/standard_fonts/',import.meta.url));
export async function rasterizeVisualPdf(bytes:Uint8Array, label:string) {
  const task=getDocument({
    data:new Uint8Array(bytes), useSystemFonts:true, useWasm:false, verbosity:0,
    disableFontFace:true, enableXfa:false, stopAtErrors:true,
    standardFontDataUrl:fontDir, maxImageSize:16_777_216,
  });
  let timedOut=false;
  const timer=setTimeout(()=>{timedOut=true;void task.destroy().catch(()=>{});},12_000);
  try {
    const doc=await task.promise;
    if (doc.numPages!==1) throw Error(`${label}: PDF must contain exactly one page (found ${doc.numPages}).`);
    const page=await doc.getPage(1), vp=page.getViewport({scale:1});
    if (![vp.width,vp.height].every(n=>Number.isFinite(n) && n>=1 && n<=20_000))
      throw Error(`${label}: unsupported PDF page dimensions.`);
    const viewport=page.getViewport({scale:Math.min(2,MAX_SIDE/Math.max(vp.width,vp.height))});
    const widthPx=Math.ceil(viewport.width),heightPx=Math.ceil(viewport.height);
    const canvas=createCanvas(widthPx,heightPx);
    await page.render({canvas:null,canvasContext:canvas.getContext('2d') as unknown as CanvasRenderingContext2D,viewport}).promise;
    return {png:canvas.toBuffer('image/png'),widthPx,heightPx};
  } catch (error) {
    if (timedOut) throw Error(`${label}: local PDF rendering timed out.`);
    if (error instanceof Error && error.message.startsWith(label+':')) throw error;
    throw Error(`${label}: PDF is unreadable, encrypted, or unsupported by the local renderer.`);
  } finally {clearTimeout(timer); await task.destroy();}
}
