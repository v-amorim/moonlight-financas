import { localToday, longDate, money } from "./format.js";
import { html, icon } from "./html.js";
import { head, panel } from "./parts.js";

const GROUPS = 11;

const dots = html`<span class="dots"><i></i><i></i><i></i></span>`;
const again = (action) => html`<button type="button" class="btn small" data-${action}>Tentar de novo</button>`;
const frame = html`<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M1 22V10a9 9 0 019-9h12M78 1h12a9 9 0 019 9v12M99 78v12a9 9 0 01-9 9H78M22 99H10a9 9 0 01-9-9V78"/></svg>`;

const PROBLEMS = {
  NotAllowedError: ["Câmera bloqueada", "Libere nas permissões do navegador"],
  NotFoundError: ["Nenhuma câmera encontrada"],
  ReaderError: ["O leitor de códigos não carregou", "Confira a internet"]
};
const REFUSED = {
  rejected: "A Sefaz recusou a nota",
  unreadable: "A Sefaz não mostrou os itens",
  canceled: "Esta nota foi cancelada"
};

// What the page says and holds in the frame, for a note already read or a camera that did not open.
function readState(note, problem) {
  if (note?.status === "refused") return { text: REFUSED[note.error] ?? REFUSED.rejected, detail: note.detail, held: note.error !== "canceled" && again("ask-again") };
  if (note) return { text: "Buscando os itens na Sefaz", held: dots, busy: true };
  if (!problem) return { text: "Aponte para o QR Code ou o código de barras", live: true };
  const [text, detail] = PROBLEMS[problem] ?? ["A câmera não abriu"];
  return { text, detail, held: again("camera") };
}

// The phone gets the camera and the computer the drop area; the style sheet shows one of them.
export function scanPage(note, problem) {
  const { text, detail, held, busy, live } = readState(note, problem);
  const said = (kind) => html`<p class="${kind}">${text}</p>${detail && html`<p class="mute">${detail}</p>`}`;
  return html`<div class="scan" ${busy && "data-busy"}><h1 class="hidden">Ler nota</h1>${live && html`<video muted playsinline aria-label="Imagem da câmera"></video>`}
      <div class="finder">${frame}${held}</div>
      <div class="said" role="status">${said("")}</div>
      ${!busy && html`<div class="ways"><button type="button" class="btn" data-file>${icon("file")}Foto ou arquivo</button><button type="button" class="btn" data-go="chave">${icon("digits")}Digitar chave</button></div>`}
      <button type="button" class="round" data-leave-note aria-label="Fechar">${icon("close")}</button></div>
    <div class="desk"><h1>Ler nota</h1>
      <div class="drop">${note?.status === "refused" ? html`${icon("close")}<div role="status">${said("")}</div>${held}<button type="button" class="btn small" data-leave-note>Descartar nota</button>`
        : note ? html`${held}<div role="status">${said("")}</div>` : html`${icon("file")}<p>Arraste ou cole a imagem, o PDF ou o XML da nota</p><button type="button" class="btn" data-file>Escolher arquivo</button>`}</div>
      <form id="link" class="joined"><input name="code" class="field" autocomplete="off" aria-label="Chave ou link da nota" placeholder="Chave ou link da nota"><button class="btn go">Ler nota</button></form></div>`;
}

export const keyPage = () => html`${head("Digitar chave")}
  <form id="key" class="stack"><div class="groups">${Array.from({ length: GROUPS }, (_, i) =>
    html`<input class="field" inputmode="numeric" autocomplete="off" maxlength="4" aria-label="Grupo ${i + 1} de ${GROUPS}">`)}</div>
    <button class="btn go" disabled>Ler nota</button></form>`;

const WAITING = { offline: "Esperando internet", "sefaz-unreachable": "Esperando a Sefaz" };

function noteRow({ key, readAt, status, error, receipt }, today) {
  const at = new Date(readAt);
  const paper = `Nota de ${longDate(localToday(at), today).toLowerCase()}, ${at.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
  const [name, sub, page] = {
    waiting: () => [paper, WAITING[error] ?? "Buscando os itens"],
    refused: () => [paper, REFUSED[error] ?? REFUSED.rejected, "ler"],
    ready: () => [receipt.store.name, `${longDate(receipt.issuedAt.slice(0, 10), today)}, R$ ${money(receipt.totalCents)}`, "nota"]
  }[status]();
  return html`<div class="row"><div>${name}<small>${sub}</small></div>${page && html`<button type="button" class="btn small" data-go="${page}/${key}" aria-label="Conferir: ${name}">Conferir</button>`}</div>`;
}

export const notesPanel = (notes, today) => notes.length > 0 && panel("Notas para conferir", notes.map((note) => noteRow(note, today)), "notes");
