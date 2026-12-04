import './panel.css';

const STORED = 'studio:panel';
const CHEVRON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export function retractablePanel(app = document.querySelector('.app')) {
  const toggle = document.createElement('button');
  toggle.id = 'panelToggle';
  toggle.type = 'button';
  toggle.innerHTML = CHEVRON;
  const show = (open) => {
    app.classList.toggle('panel-closed', !open);
    toggle.setAttribute('aria-expanded', open);
    toggle.title = open ? 'Hide the panel' : 'Show the panel';
    toggle.setAttribute('aria-label', toggle.title);
  };
  toggle.addEventListener('click', () => {
    const open = app.classList.contains('panel-closed');
    localStorage.setItem(STORED, open ? 'open' : 'closed');
    show(open);
  });
  app.querySelector('.stage').append(toggle);
  show(localStorage.getItem(STORED) !== 'closed');
}
