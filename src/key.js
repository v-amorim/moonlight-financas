import { isKey, isOnlineKey } from "../worker/src/nfce.js";

const STATES = {
  11: "RO", 12: "AC", 13: "AM", 14: "RR", 15: "PA", 16: "AP", 17: "TO",
  21: "MA", 22: "PI", 23: "CE", 24: "RN", 25: "PB", 26: "PE", 27: "AL", 28: "SE", 29: "BA",
  31: "MG", 32: "ES", 33: "RJ", 35: "SP", 41: "PR", 42: "SC", 43: "RS",
  50: "MS", 51: "MT", 52: "GO", 53: "DF"
};
const CNPJ_WEIGHTS = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

export const describeKey = (key) => ({
  state: STATES[key.slice(0, 2)] ?? null,
  month: `20${key.slice(2, 4)}-${key.slice(4, 6)}`,
  cnpj: key.slice(6, 20),
  number: Number(key.slice(25, 34)),
  online: isOnlineKey(key)
});

function hasValidCnpj(cnpj) {
  const digit = (length) => {
    const sum = CNPJ_WEIGHTS.slice(-length).reduce((total, weight, i) => total + weight * (cnpj.charCodeAt(i) - 48), 0);
    return sum % 11 < 2 ? 0 : 11 - sum % 11;
  };
  return Number(cnpj[12]) === digit(12) && Number(cnpj[13]) === digit(13);
}

// One check digit lets 1 misread key in 11 through, so a key read from printed digits has to make sense as a whole.
export const isPlausibleKey = (key) => isKey(key) && key.slice(0, 2) in STATES && /^(0[1-9]|1[0-2])$/.test(key.slice(4, 6))
  && /^(55|65)$/.test(key.slice(20, 22)) && /[1-9]/.test(key[34]) && hasValidCnpj(key.slice(6, 20));
