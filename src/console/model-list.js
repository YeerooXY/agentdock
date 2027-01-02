// The models of an agent in a select: its default, what the program offers, and one typed by hand.
export function modelList(select, call) {
  let turn = 0;
  const option = id => [...select.options].find(item => item.value === id);
  function add(name, id) {
    if (option(id)) option(id).textContent = name;
    else select.add(new Option(name, id), select.lastElementChild);
  }
  return {
    /** `chosen` stays in the list, also when the program no longer offers it. */
    async fill(provider, offered, chosen = '') {
      const mine = ++turn;
      select.innerHTML = '<option value="">Agent default</option><option value="__custom__">Enter a model…</option>';
      if (chosen) { add(chosen, chosen); select.value = chosen; }
      if (!offered) return;
      try { for (const model of await call('session.models', provider)) if (turn === mine) add(model.name, model.id); }
      catch { /* A model can still be typed when the list is unavailable. */ }
    },
    /** An answer that is on its way changes nothing any more. */
    stop() { ++turn; }
  };
}
