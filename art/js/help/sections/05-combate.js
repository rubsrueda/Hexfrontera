(function (G) {
  const HF = G.HF = G.HF || {};
  HF.HELP_SECTIONS = HF.HELP_SECTIONS || [];
  HF.HELP_SECTIONS.push({
    id: 'combate',
    titleKey: 'HELP_05_TITLE',
    icon: '⚔️',
    category: 'combate',
    order: 5,
    tags: ['combate', 'ataque', 'defensa', 'unidades', 'niveles', 'fusión', 'pretoriano', 'determinista'],
    blocks: [
      { type: 'h3', key: 'HELP_05_H3_1' },
      { type: 'p', key: 'HELP_05_P_1' },
      { type: 'ul', items: ['HELP_05_LI_1', 'HELP_05_LI_2'] },
      { type: 'h3', key: 'HELP_05_H3_2' },
      { type: 'p', key: 'HELP_05_P_2' },
      { type: 'ul', items: ['HELP_05_LI_3', 'HELP_05_LI_4', 'HELP_05_LI_5'] },
      { type: 'p', key: 'HELP_05_P_3', class: 'small' },
      { type: 'h3', key: 'HELP_05_H3_3' },
      { type: 'ul', items: ['HELP_05_LI_6', 'HELP_05_LI_7', 'HELP_05_LI_8'] },
      { type: 'h3', key: 'HELP_05_H3_4' },
      { type: 'p', key: 'HELP_05_P_4', class: 'dim small' },
      { type: 'h3', key: 'HELP_05_H3_5' },
      { type: 'table', thead: ['HELP_05_TH_1', 'HELP_05_TH_2', 'HELP_05_TH_3'],
        rows: [
          ['HELP_05_T1_1', 'HELP_05_T1_2', 'HELP_05_T1_3'],
          ['HELP_05_T2_1', 'HELP_05_T2_2', 'HELP_05_T2_3'],
          ['HELP_05_T3_1', 'HELP_05_T3_2', 'HELP_05_T3_3'],
          ['HELP_05_T4_1', 'HELP_05_T4_2', 'HELP_05_T4_3'],
          ['HELP_05_T5_1', 'HELP_05_T5_2', 'HELP_05_T5_3'],
          ['HELP_05_T6_1', 'HELP_05_T6_2', 'HELP_05_T6_3']
        ]
      }
    ]
  });
})(typeof window !== 'undefined' ? window : globalThis);