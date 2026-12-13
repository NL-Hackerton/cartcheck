import summary from '../data/eval-summary.json';
import { packs, vocabulary } from '../rules/engine';

interface TacoRow {
  item: string;
  label: string;
  gt: number;
  apDetector: number;
  apTwoStage: number;
}

interface CityRow {
  city: string;
  photos: number;
  contaminated: number;
  autoFlagRecall: number;
  autoFlagPrecision: number;
  anyFlagRecall: number;
  cleanPassed: number;
  cleanTotal: number;
}

interface CartSet {
  photos: number;
  cities: CityRow[];
  reviewShare: number;
  aucDetector: number;
  aucTwoStage: number;
  cv: { precision: number; recall: number };
  labelKappa: number | null;
}

interface LatencyRow {
  device: string;
  backend: string;
  firstLoadMB: number;
  seconds: number;
}

const f = (v: number | null, digits = 2) => (v === null || Number.isNaN(v) ? '—' : v.toFixed(digits));

function CartTable({ set }: { set: CartSet }) {
  return (
    <table className="mt-1 w-full text-left">
      <thead className="text-xs uppercase text-slate-500">
        <tr>
          <th>City rules</th>
          <th>Contaminated photos</th>
          <th>Caught automatically</th>
          <th>Auto-flag precision</th>
          <th>Caught incl. review queue</th>
          <th>Clean carts passed</th>
        </tr>
      </thead>
      <tbody>
        {set.cities.map((c) => (
          <tr key={c.city} className="border-t border-slate-100">
            <td className="py-1 font-medium">{c.city}</td>
            <td>{c.contaminated}</td>
            <td>{f(c.autoFlagRecall)}</td>
            <td>{f(c.autoFlagPrecision)}</td>
            <td>{f(c.anyFlagRecall)}</td>
            <td>
              {c.cleanPassed}/{c.cleanTotal}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const CREDITS = [
  ['OWLv2 (google/owlv2-base-patch16-ensemble)', 'Apache-2.0', 'Stage 1: open-vocabulary detector', 'https://huggingface.co/google/owlv2-base-patch16-ensemble'],
  ['SigLIP 2 (google/siglip2-base-patch16-224)', 'Apache-2.0', 'Stage 2: crop verification', 'https://huggingface.co/google/siglip2-base-patch16-224'],
  ['onnx-community ONNX exports of both models', 'Apache-2.0', 'Browser weights', 'https://huggingface.co/onnx-community'],
  ['Transformers.js', 'Apache-2.0', 'In-browser inference', 'https://github.com/huggingface/transformers.js'],
  ['TACO dataset', 'CC BY 4.0', 'Evaluation set', 'http://tacodataset.org'],
  ['React, Vite, Tailwind CSS', 'MIT', 'App shell', 'https://react.dev'],
  ['Chart.js, react-chartjs-2', 'MIT', 'Charts', 'https://www.chartjs.org'],
  ['Dexie', 'Apache-2.0', 'On-device storage (IndexedDB)', 'https://dexie.org'],
  ['jsPDF', 'MIT', 'Tag PDF', 'https://github.com/parallax/jsPDF'],
  ['qrcode-generator', 'MIT', 'QR code on the tag', 'https://github.com/kazuhikoarase/qrcode-generator'],
];

export function AboutPage() {
  const taco = summary.taco as { imagesTest: number; rows: TacoRow[]; note: string } | null;
  const cart = summary.cart as { tuning: CartSet; heldOut: CartSet | null } | null;
  const auto = Math.round(vocabulary.verification.autoProbability * 100);
  const latency = summary.latency as LatencyRow[];
  return (
    <div className="mx-auto max-w-4xl space-y-6 text-sm leading-relaxed">
      <section>
        <h2 className="text-lg font-semibold">How CartCheck works</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>The auditor photographs an open recycling cart. The photo is re-encoded on the device (metadata and GPS removed) and never uploaded.</li>
          <li>
            Stage 1: an open-vocabulary detector (OWLv2) runs in the browser with WebGPU or WebAssembly and proposes boxes for{' '}
            {vocabulary.items.length} item types from plain-language queries, so a city can add a local problem item without retraining a model.
          </li>
          <li>
            Stage 2: every proposed box is cropped and checked by a second model (SigLIP 2) that compares the crop with all item descriptions and a
            few "background" descriptions. The box is kept only if the proposed item is likely; that probability is shown next to each item.
          </li>
          <li>
            A rule pack for the chosen city ({packs.map((p) => p.name).join(', ')}) turns each item into accepted / not accepted / check locally, with
            the exact sentence from the city's own sorting page and the date it was checked.
          </li>
          <li>
            Possible contaminants below {Math.round(vocabulary.verification.autoProbability * 100)}% are dashed and are not counted until the
            auditor confirms them. The auditor can relabel, remove, or add items.
          </li>
          <li>The cart gets a decision (OK, tag, or do not collect), a printable feedback tag, and a record for the route dashboard and pilot analysis.</li>
        </ol>
      </section>

      <section>
        <h2 className="text-lg font-semibold">Evaluation</h2>
        <p className="text-slate-600">
          All numbers below come from the scripts in <code>eval/</code> of the repository and can be reproduced. {summary.note}
        </p>
        {cart && (
          <>
            {cart.heldOut && (
              <>
                <h3 className="mt-3 font-semibold">
                  Held-out cart photos ({cart.heldOut.photos} openly licensed photos collected after the cut-offs were fixed)
                </h3>
                <CartTable set={cart.heldOut} />
                <p className="text-xs text-slate-500">
                  No setting was changed for these photos. Share of photos that needed at least one auditor confirmation (NYC rules):{' '}
                  {f(cart.heldOut.reviewShare)}. ROC AUC for "is this cart contaminated?": detector alone {f(cart.heldOut.aucDetector)}, with crop
                  verification {f(cart.heldOut.aucTwoStage)}. Agreement between two independent labellings on "contaminated under NYC rules":
                  Cohen's κ {f(cart.heldOut.labelKappa)}.
                </p>
              </>
            )}
            <h3 className="mt-3 font-semibold">Tuning cart photos ({cart.tuning.photos} openly licensed photos where the cut-offs were chosen)</h3>
            <CartTable set={cart.tuning} />
            <p className="text-xs text-slate-500">
              Share of photos that needed at least one auditor confirmation (NYC rules): {f(cart.tuning.reviewShare)}. The {auto}% auto-count
              cut-off was chosen on these photos; with the cut-off picked on one half and tested on the other (2-fold cross-validation, 50 repeats)
              the NYC precision is {f(cart.tuning.cv.precision)} and recall {f(cart.tuning.cv.recall)}. ROC AUC: detector alone{' '}
              {f(cart.tuning.aucDetector)}, with crop verification {f(cart.tuning.aucTwoStage)}. Label agreement: Cohen's κ{' '}
              {f(cart.tuning.labelKappa)}.
            </p>
          </>
        )}
        {taco && (
          <>
            <h3 className="mt-3 font-semibold">Item detection on TACO test split ({taco.imagesTest} images, box IoU ≥ 0.5, average precision)</h3>
            <table className="mt-1 w-full text-left">
              <thead className="text-xs uppercase text-slate-500">
                <tr>
                  <th>Item</th>
                  <th>Boxes</th>
                  <th>Detector only</th>
                  <th>With verification</th>
                </tr>
              </thead>
              <tbody>
                {taco.rows.map((r) => (
                  <tr key={r.item} className="border-t border-slate-100">
                    <td className="py-1">{r.label}</td>
                    <td>{r.gt}</td>
                    <td>{f(r.apDetector)}</td>
                    <td>{f(r.apTwoStage)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-slate-500">{taco.note}</p>
          </>
        )}
        {latency.length > 0 && (
          <>
            <h3 className="mt-3 font-semibold">Speed</h3>
            <table className="mt-1 w-full text-left">
              <thead className="text-xs uppercase text-slate-500">
                <tr>
                  <th>Device</th>
                  <th>Backend</th>
                  <th>First download</th>
                  <th>Seconds per photo</th>
                </tr>
              </thead>
              <tbody>
                {latency.map((l) => (
                  <tr key={`${l.device}-${l.backend}`} className="border-t border-slate-100">
                    <td className="py-1">{l.device}</td>
                    <td>{l.backend}</td>
                    <td>{l.firstLoadMB} MB</td>
                    <td>{f(l.seconds, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold">Limits</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>Contamination is measured as item count and detected area, a proxy that cannot replace weight-based MRF audits.</li>
          <li>TACO shows litter on the ground, not the inside of carts; the cart photo sets are small.</li>
          <li>Rule packs cover three cities and must be re-checked when the city changes its guidance (each rule shows its check date).</li>
          <li>The pilot screens show the design and analysis; the effect of the tags still has to be measured on real routes.</li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold">Credits &amp; licenses</h2>
        <table className="mt-1 w-full text-left">
          <tbody>
            {CREDITS.map(([name, license, use, url]) => (
              <tr key={name} className="border-t border-slate-100">
                <td className="py-1">
                  <a className="underline" href={url} target="_blank" rel="noreferrer">
                    {name}
                  </a>
                </td>
                <td>{license}</td>
                <td>{use}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-slate-500">Sample photos are credited under each photo and listed in the repository with their licenses.</p>
      </section>
    </div>
  );
}
