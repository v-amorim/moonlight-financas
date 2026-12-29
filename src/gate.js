import { moon, stars } from "./charts.js";
import { html, icon } from "./html.js";

const input = (name, label, error, { value = "", type = "text", autocomplete = "off" } = {}) => html`<input class="field" name="${name}" type="${type}" value="${value}" aria-label="${label}"
  autocomplete="${autocomplete}" autocapitalize="none" spellcheck="false" required ${error && html`aria-invalid="true" aria-describedby="gate-error"`}>`;
const eyeName = (shown) => (shown ? "Esconder senha" : "Mostrar senha");
const secret = (label, error, { shown = false, ...rest } = {}) => html`<span class="secret">${input("password", label, error, { ...rest, type: shown ? "text" : "password" })}
  <button type="button" data-eye aria-label="${eyeName(shown)}">${icon(shown ? "eyeOff" : "eye")}</button></span>`;
const labeled = (label, field) => html`<label class="labeled"><span>${label}</span>${field}</label>`;
const go = (label) => html`<button class="btn go">${label}</button>`;
const night = (stage, sky, bottom) => html`<form class="gate" id="gate" data-stage="${stage}"><div class="sky">${stars}${sky}</div>
  <div class="bottom">${bottom}</div></form>`;
const line = (error) => error && html`<small class="missing" id="gate-error" role="alert">${error}</small>`;
const LEAVE = html`<button type="button" class="btn quiet" data-sign-out>Sair da conta</button>`;

const STAGES = {
  starting: () => night("starting", html`${moon(0)}<span class="dots" role="status" aria-label="Abrindo"><i></i><i></i><i></i></span>`, ""),
  signIn: (error, { name = "", password = "" }) => night("signIn", html`${moon(0.7)}<h1>Moonlight Finanças</h1>`,
    html`${labeled("Nome", input("name", "Nome", error, { value: name, autocomplete: "username" }))}
      ${labeled("Senha", secret("Senha", error, { value: password, autocomplete: "current-password" }))}${line(error)}${go("Entrar")}`),
  openHouse: (error) => night("openHouse", html`${moon(0)}<h1>Senha da casa</h1>`, html`${secret("Senha da casa", error)}${line(error)}${go("Abrir")}${LEAVE}`),
  createHouse: (error, { password = "" }) => night("createHouse", html`${moon(0)}<h1>Crie a senha da casa</h1>`,
    html`${secret("Senha da casa", error, { value: password, shown: true })}${line(error)}
      <p class="loss">Sem esta senha, contas, saldo, metas e tetos se perdem. Ninguém consegue recuperar.</p>${go("Criar senha")}${LEAVE}`),
  unloaded: () => night("unloaded", html`${moon(0)}<h1>O app não carregou. Confira a internet</h1>`, html`<button type="button" class="btn go" data-retry>Tentar de novo</button>`),
  stuck: (error) => night("stuck", html`${moon(0)}<h1>${error}</h1>`, html`<button type="button" class="btn go" data-retry>Tentar de novo</button>${LEAVE}`)
};

export const gatePage = (stage, error, typed = {}) => STAGES[stage](error, typed);

export function toggleEye(button) {
  const field = button.parentElement.querySelector("input");
  const shown = field.type === "password";
  field.type = shown ? "text" : "password";
  button.ariaLabel = eyeName(shown);
  button.innerHTML = icon(shown ? "eyeOff" : "eye");
}

// The button keeps its width while the work runs. Returns what puts it back.
export function setBusy(button) {
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  button.insertAdjacentHTML("beforeend", html`<span class="dots"><i></i><i></i><i></i></span>`);
  return () => {
    button.disabled = false;
    button.removeAttribute("aria-busy");
    button.querySelector(".dots").remove();
  };
}
