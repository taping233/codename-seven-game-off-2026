import { assetUrl } from '../core/asset-url.js';
const paintedIcons = new Set(['warehouse', 'expedition', 'wood', 'rations', 'key', 'coin', 'personnel', 'shop', 'archive', 'rune']);
const resourceIconsE = new Set(['wood', 'rations', 'key', 'coin']);
export function baseIcon(id, fallback = 'archive') {
  return paintedIcons.has(id) ? `<img class="base-painted-icon" src="${assetUrl(`assets/icons/${resourceIconsE.has(id) ? 'base-v12' : 'base-v3'}/${id}.webp`)}" alt="" aria-hidden="true">` : window.SDT.Icons.img(fallback);
}
const portraits = {
  dog: '<path d="M63 76 39 51Q17 92 43 133l20-16m114-41 24-25q22 41-4 82l-20-16" fill="var(--pet-dark)"/><path d="M61 89q0-40 59-40t59 40v59q-7 39-59 40-52-1-59-40Z" fill="var(--pet-light)"/><path d="M67 89q9-38 35-29l-1 46q-18 16-34-2" fill="var(--pet-dark)"/><ellipse cx="120" cy="149" rx="39" ry="29" fill="var(--pet-paper)"/><path d="m107 139 13 12 13-12Z" fill="var(--pet-dark)"/><path d="M120 151v13m0-1q-12 13-23 0m23 0q12 13 23 0"/><circle cx="86" cy="114" r="5"/><circle cx="154" cy="114" r="5"/><path d="M77 179q43 16 86 0l-5 17H82Z" fill="var(--pet-accent)"/>',
  falcon: '<path d="M39 144q14-69 56-86l23 26q-4-35 40-47-6 25 3 43 42 13 36 57l-39-7-16 59-35-12-22-36Z" fill="var(--pet-dark)"/><path d="m105 90 52-5q21 7 17 27l-29 15-23 38-30-25Z" fill="var(--pet-light)"/><path d="m152 116 45 8-24 22-29-12" fill="var(--pet-accent)"/><path d="m71 139 26-37m-18 54 20-25m13 39 17-24"/><circle cx="151" cy="99" r="5" fill="var(--pet-dark)"/>',
  cat: '<path d="m65 91-6-48 48 23h27l48-23-7 48q15 18 15 49-3 49-70 49-67 0-70-49 0-31 15-49Z" fill="var(--pet-light)"/><path d="m69 71 10-6 15 17m52 0 15-17 10 6" fill="var(--pet-accent)"/><path d="m76 117 18-4m52 0 18 4m-104 21-22-6m24 19-25 4m143-17 22-6m-24 19 25 4"/><path d="m109 137 11 10 11-10Z" fill="var(--pet-dark)"/><path d="M120 147v11m0 0q-10 9-19 0m19 0q10 9 19 0"/><circle cx="120" cy="184" r="15" fill="var(--pet-accent)"/><path d="M120 178v12"/>',
  robot: '<path d="M120 43V29"/><circle cx="120" cy="23" r="6" fill="var(--pet-accent)"/><rect x="55" y="51" width="130" height="116" rx="22" fill="var(--pet-light)"/><path d="M55 91H39v41h16m130-41h16v41h-16" fill="var(--pet-dark)"/><rect x="72" y="76" width="96" height="43" rx="10" fill="var(--pet-dark)"/><path d="m87 96 10-6 10 6m26 0 10-6 10 6" stroke="var(--pet-accent)"/><path d="M90 141h60m-37-4v9m14-9v9"/><path d="m71 170-15 27h128l-15-27" fill="var(--pet-dark)"/><path d="M98 185h44" stroke="var(--pet-accent)"/>',
  fire: '<path d="M121 34q11 37 45 51-4-19 1-29 15 19 20 33 35 51-4 91-24 26-63 26-62 0-74-55-7-34 28-62-1 27 16 34 35-42 31-89Z" fill="var(--pet-accent)"/><path d="M119 100q-23 28-35 44-20 38 35 42 57-7 32-43-6 17-16 13-4-34-16-56Z" fill="var(--pet-light)"/><path d="m90 155 10 3m40 0 10-3m-40 14q10 8 20 0"/>',
  penguin: '<path d="M67 103q0-64 53-64t53 64v57q-3 38-53 38t-53-38Z" fill="var(--pet-dark)"/><path d="M93 79q13-18 27 0 14-18 27 0l11 50q13 53-38 53-51 0-38-53Z" fill="var(--pet-paper)"/><path d="m102 114 18 16 18-16Z" fill="var(--pet-accent)"/><circle cx="102" cy="98" r="5"/><circle cx="138" cy="98" r="5"/><path d="m64 128-23 37m135-37 23 37M76 196h32m24 0h32"/><path d="M72 142q48 17 96 0l-2 13q-44 17-92 0Z" fill="var(--pet-accent)"/>'
};
export function partnerPortrait(id) {
  if (['dog', 'falcon', 'cat', 'robot', 'fire', 'penguin'].includes(id)) return `<img class="companion-art companion-${id}" src="${assetUrl(`assets/icons/base-v3/companion-${id}.webp?art=20261126`)}" alt="" aria-hidden="true">`;
  return `<svg class="companion-art companion-${id in portraits ? id : 'dog'}" viewBox="0 0 240 240" aria-hidden="true" fill="none" stroke="var(--pet-dark)" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"><circle cx="120" cy="120" r="111" stroke="currentColor" stroke-opacity=".18" stroke-width="2"/><path d="M10 120h17m186 0h17M120 10v17m0 186v17" stroke="currentColor" stroke-opacity=".3" stroke-width="2"/>${portraits[id] || portraits.dog}</svg>`;
}
export function facilityIllustration(id) {
  const bag = `<path fill="#a8a18c" d="m98 71 15-14 59-7 16 15-2 89-18 17-71-8Z"/>
    <path fill="#d4cebc" d="m97 71 69-7 2 107-72-9-5-71Z"/>
    <path fill="#b5ad94" d="m166 64 21 1-1 88-18 18Z"/>
    <path fill="#cbc5af" d="m91 83 4-17 16-8 61-6 11 12-15 17-58 10Z"/>
    <path fill="#f3c746" d="m108 85 8-1 1 31-8 1zm37-5 8-1 1 32-8 1Z"/>
    <path fill="#bbb5a0" d="m105 115 46-3 6 9-1 28-49 2-4-9Z"/>
    <path fill="none" d="m108 122 46-2m-44 10 1 12 36-2 1-12m23-30 12-9-1 38-10 10m-61-80 1-11q2-12 16-14l11-1q13-1 17 10l1 8m-37-2 1-10q1-6 10-7l9-1q7 0 9 6l2 7"/>
    <path stroke-width=".9" stroke-dasharray="2 2" fill="none" d="m101 94 3 61 56 7-2-72m-59-23 14 14 42-6 12-10"/>`;
  const shelf = `<path fill="#b9b6a4" d="m64 66 102-19 48 17-100 23Z"/>
    <g fill="#ded8c7"><path d="m68 67 6 2v84l-6-2Zm40 16 7 2v90l-7-2Zm95-20 6-1v85l-6 1Zm-41-12 6-1v79l-6 1Z"/></g>
    <g fill="#afa996"><path d="m68 108 96-20 43 15-95 24Zm0 38 96-22 43 14-95 27Z"/></g>
    <g fill="#d8c9a1"><path d="m80 82 32-6 19 7-31 8Zm0 0 20 9v23l-20-8Zm20 9 31-8v23l-31 8Z"/>
    <path d="m139 69 32-6 17 7-31 8Zm0 0 18 9v23l-18-7Zm18 9 31-8v23l-31 8Z"/>
    <path d="m102 128 43-10 22 8-43 11Zm0 0 22 9v20l-22-8Zm22 9 43-11v20l-43 11Z"/></g>
    <path fill="#f3c746" d="m107 92 9-2v7l-9 2zm54-12 10-2v6l-10 2zm-30 59 14-3v7l-14 3Z"/>`;
  return `<svg class="facility-art" viewBox="${id === 'bag' ? '53 30 165 153' : '58 40 161 144'}" fill="none" aria-hidden="true" stroke="#373932" stroke-width="1.8" stroke-linejoin="round">
    <g stroke-width=".6" opacity=".55" stroke-dasharray="4 3"><path d="M49 184h176M55 36v154m157-149v147M45 64h182"/></g>
    <g>${id === 'bag' ? bag : shelf}</g>
    <g stroke-width=".8"><path d="M62 177h137m-137-4v8m137-8v8m15-113v89m-4-89h8m-8 89h8"/></g>
    </svg>`;
}
