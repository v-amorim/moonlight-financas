import { findKey } from "../worker/src/nfce.js";
import { setBusy } from "./gate.js";
import { readHistory } from "./history.js";
import { html } from "./html.js";
import { readPaper } from "./invoice.js";
import { readPicture } from "./key-photo.js";
import { readProduct } from "./market.js";
import { parseOfx } from "./ofx.js";
import { readCamera, readCode } from "./scan.js";
import { productSays } from "./scan-pages.js";
import { openLabelReader, watchLabels } from "./shelf.js";

const KEY_LENGTH = 44;
const COMPUTER = matchMedia("(min-width: 1024px)");
const $ = (selector) => document.querySelector(selector);

const FILES = "image/*,.pdf,.xml,.csv,application/pdf,application/xml,text/xml";
const REFUSED = {
  "not-invoice": "Nenhuma nota, boleto ou Pix neste arquivo",
  scheduled: "Este Pix está agendado. Envie o comprovante depois do pagamento",
  unreadable: "Não deu para ler os itens deste PDF. Envie o XML da nota",
  canceled: "Esta nota foi cancelada ou negada pela Sefaz",
  returned: "Esta nota é de devolução",
  "not-purchase": "Esta nota não é de uma compra",
  "not-statement": "O extrato está incompleto. Baixe de novo no app do banco, em OFX",
  locked: "Este PDF pede senha. Envie o XML da nota",
  "reader-unavailable": "O leitor de PDF não carregou. Confira a internet"
};

// Turns the camera, a picture, a pasted text or typed digits into the code of a note, a bank slip or a Pix and hands it to `take`. A PDF or an XML of a note already brings the whole receipt.
export function startReader({ take, takeInvoice, takeHistory, takeStatement, redraw, toast }) {
  let watching = null;
  let problem = null;
  let still = null;
  let picker = null;

  function watch() {
    watching?.abort();
    watching = null;
    const scan = $(".scan");
    if (!scan) problem = still = null;
    if (still && "busy" in (scan?.dataset ?? {})) scan.prepend(still);
    const video = scan?.querySelector("video");
    if (!video || COMPUTER.matches || document.hidden) return;
    const stop = new AbortController();
    watching = stop;
    const isProduct = "product" in scan.dataset;
    let labels = null;
    let isWrong = false;
    let said = "";
    function say() {
      const text = String(productSays(isWrong, labels.state));
      if (text !== said) scan.querySelector(".said").innerHTML = said = text;
    }
    let settle;
    if (isProduct) {
      labels = openLabelReader();
      const see = watchLabels(video, scan.querySelector(".finder"));
      settle = (code) => {
        say();
        return see(code);
      };
      // A camera opened again starts without the warning of the last one.
      say();
    }
    const onWrong = (is) => { isWrong = is; };
    readCamera(video, stop.signal, isProduct ? readProduct : readCode, { onWrong, settle }).then((found) => {
      if (!found) return;
      still = found.still;
      take(found.code);
    }).catch((error) => {
      if (stop.signal.aborted) return;
      console.error(error);
      problem = error.name;
      redraw();
    });
  }

  async function readPhoto(image) {
    try {
      const code = await readPicture(image);
      if (code) return () => take(code);
      toast("Nenhum código encontrado na imagem. Tente outra foto ou digite a chave");
    } catch (error) {
      console.error(error);
      toast(error.name === "ReaderError" ? "O leitor de códigos não carregou. Confira a internet" : "Não deu para abrir a imagem. Escolha outra");
    }
  }

  const isStatement = async (file) => /OFXHEADER|<OFX>/i.test(await file.slice(0, 2048).text());
  const accountsIn = async (file) => parseOfx(new Uint8Array(await file.arrayBuffer())).accounts;

  // One broken file stops them all, so no month is left out without a word.
  async function readStatements(files) {
    if (!(await Promise.all(files.map(isStatement))).every(Boolean)) return toast("Só extratos OFX entram juntos. Envie as notas uma por vez");
    const accounts = [];
    for (const file of files) {
      try {
        accounts.push(...await accountsIn(file));
      } catch (error) {
        if (!(error.code in REFUSED)) throw error;
        return toast(`${file.name}: ${REFUSED[error.code]}`);
      }
    }
    takeStatement(accounts);
  }

  async function readDocument(file) {
    try {
      if (await isStatement(file)) {
        const accounts = await accountsIn(file);
        return () => takeStatement(accounts);
      }
      const { receipt, ...payment } = await readPaper(file);
      return () => (receipt ? takeInvoice(receipt) : take(payment));
    } catch (error) {
      if (error.code === "picture") return readPhoto(error.detail);
      if (!(error.code in REFUSED)) throw error;
      toast(REFUSED[error.code]);
      if (error.code === "unreadable") return () => take({ key: error.detail });
    }
  }

  async function readOldNotes(files) {
    try {
      takeHistory(readHistory(await Promise.all(files.map((file) => file.text()))));
    } catch (error) {
      if (!(error.code in REFUSED)) throw error;
      toast(REFUSED[error.code]);
    }
  }

  function readFiles(files) {
    const tables = files.filter(({ name }) => /\.csv$/i.test(name));
    if (tables.length) return readOldNotes(tables);
    return files.length > 1 ? readStatements(files) : readFile(files[0]);
  }

  async function readFile(file) {
    const button = [...document.querySelectorAll("#page [data-file]")].find((choice) => choice.offsetWidth);
    const free = button && setBusy(button);
    const open = await (file.type.startsWith("image/") ? readPhoto : readDocument)(file).finally(() => free?.());
    open?.();
  }

  function clearError(form) {
    $("#page .missing")?.remove();
    for (const field of form.querySelectorAll("[aria-invalid]")) {
      field.removeAttribute("aria-invalid");
      field.removeAttribute("aria-describedby");
    }
  }

  function checkGroups(form) {
    clearError(form);
    form.querySelector(".go").disabled = digitsIn(form).length !== KEY_LENGTH;
  }

  const digitsIn = (form) => [...form.querySelectorAll(".field")].map((field) => field.value).join("");

  function fillGroups(form, text) {
    const digits = findKey(text) ?? text.replace(/\D/g, "").slice(0, KEY_LENGTH);
    const fields = [...form.querySelectorAll(".field")];
    fields.forEach((field, i) => { field.value = digits.slice(i * 4, i * 4 + 4); });
    checkGroups(form);
    (fields.find((field) => field.value.length < 4) ?? form.querySelector(".go")).focus();
  }

  document.addEventListener("input", ({ target }) => {
    if (target.form?.id === "link") clearError(target.form);
    if (target.form?.id !== "key") return;
    target.value = target.value.replace(/\D/g, "");
    checkGroups(target.form);
    if (target.value.length === 4) (target.nextElementSibling ?? target.form.querySelector(".go")).focus();
  });

  document.addEventListener("keydown", ({ key, target }) => {
    if (key === "Backspace" && target.form?.id === "key" && !target.value) target.previousElementSibling?.focus();
  });

  document.addEventListener("paste", (event) => {
    const [file] = event.clipboardData.files;
    if ($("#key")) {
      event.preventDefault();
      const text = event.clipboardData.getData("text");
      const code = readCode(text);
      if (code && !code.key) take(code);
      else fillGroups($("#key"), text);
    } else if (file && $(".scan")) {
      event.preventDefault();
      readFile(file);
    }
  });

  for (const name of ["dragover", "drop"]) {
    document.addEventListener(name, (event) => {
      if (!$(".scan") || !event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      if (name === "drop") readFiles([...event.dataTransfer.files]);
    });
  }

  // A camera left on behind another app or tab would keep its light on.
  document.addEventListener("visibilitychange", watch);
  COMPUTER.addEventListener("change", watch);

  return {
    watch,
    // Opened before the camera is, so the first label does not wait for the download.
    prepare: () => { if (!COMPUTER.matches) openLabelReader(); },
    problem: () => problem,
    retry() {
      problem = null;
      redraw();
    },

    // A phone does not know the OFX type and would show the statement greyed out, so its picker takes any file.
    pickFile(kind) {
      const isBank = kind === "statement";
      picker = Object.assign(document.createElement("input"), { type: "file", accept: isBank ? "" : FILES, multiple: isBank });
      picker.onchange = () => readFiles([...picker.files]);
      picker.click();
    },

    submit(form) {
      const code = readCode(form.id === "key" ? digitsIn(form) : form.elements.code.value);
      if (!code) {
        clearError(form);
        const [text, place] = form.id === "key" ? ["Algum número não confere", form.querySelector(".groups")] : ["Nenhuma nota, boleto ou Pix neste texto. Cole o código inteiro", form];
        place.insertAdjacentHTML("afterend", html`<small class="missing" id="code-error" role="alert">${text}</small>`);
        for (const field of form.querySelectorAll(".field")) {
          field.setAttribute("aria-invalid", "true");
          field.setAttribute("aria-describedby", "code-error");
        }
        return form.querySelector(".field").focus();
      }
      take(code);
    }
  };
}
