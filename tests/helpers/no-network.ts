/**
 * No test reaches the outside. Whoever forgets to hand in a stand-in for the
 * network, or gives the option a wrong name, hears of it here, and Clothsy
 * does not.
 */
globalThis.fetch = (input) => {
  const url = input instanceof Request ? input.url : String(input);
  return Promise.reject(new Error(`A test tried to reach ${URL.canParse(url) ? new URL(url).host : url}. Tests stay on this computer.`));
};
