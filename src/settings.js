const MOON = "moonlight-financas:moon";

// A choice of this device, not data of the house, so it stays out of the store.
export const showsMoon = () => localStorage.getItem(MOON) === "on";
export const setMoon = (on) => localStorage.setItem(MOON, on ? "on" : "off");
