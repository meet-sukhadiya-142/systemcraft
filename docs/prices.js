'use strict';

const search = document.querySelector('#filter');
const rows = [...document.querySelectorAll('#rates tbody tr')];
const count = document.querySelector('#visible-count');
const empty = document.querySelector('.no-rates');

function filterPrices() {
  const terms = search.value.toLowerCase().trim().split(/\s+/);
  let visible = 0;
  for (const row of rows) {
    const text = [...row.cells].map(cell => cell.textContent).join(' ').toLowerCase();
    row.hidden = !terms.every(term => text.includes(term));
    if (!row.hidden) visible++;
  }
  count.textContent = visible;
  empty.hidden = visible !== 0;
}

document.querySelector('.price-filter').hidden = false;
search.addEventListener('input', filterPrices);
window.addEventListener('pageshow', filterPrices);
