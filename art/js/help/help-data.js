(function (G) {
  const HF = G.HF = G.HF || {};
  // Cada sección se auto-registra en HF.HELP_SECTIONS desde su propio archivo.
  // Formato de sección:
  //   { id, titleKey, category, order, tags, blocks }
  //   blocks: array de { type: 'h3'|'p'|'ul'|'table', key|items|rows, class? }
  HF.HELP_SECTIONS = HF.HELP_SECTIONS || [];
  HF.helpOrder = function () {
    const cats = {};
    for (const s of HF.HELP_SECTIONS) {
      (cats[s.category] = cats[s.category] || []).push(s);
    }
    for (const k in cats) cats[k].sort((a, b) => (a.order || 0) - (b.order || 0));
    return cats;
  };
  HF.helpFind = function (id) {
    return HF.HELP_SECTIONS.find(s => s.id === id) || null;
  };
  // Resuelve el título de una sección usando HF.t con su titleKey, o el id como fallback.
  HF.helpSectionTitle = function (s) {
    return s.titleKey ? HF.t(s.titleKey, s.id) : s.id;
  };
})(typeof window !== 'undefined' ? window : globalThis);