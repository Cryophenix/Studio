const STORED = 'studio:list';
const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4zM9 5v14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';

export function retractableList(bar = document.querySelector('.top')) {
  const toggle = bar.querySelector('#listToggle') ?? document.createElement('button');
  toggle.id = 'listToggle';
  toggle.type = 'button';
  toggle.innerHTML = ICON;
  const show = (open) => {
    document.body.classList.toggle('list-closed', !open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.title = open ? 'Hide the list' : 'Show the list';
    toggle.setAttribute('aria-label', toggle.title);
  };
  toggle.addEventListener('click', () => {
    const open = document.body.classList.contains('list-closed');
    localStorage.setItem(STORED, open ? 'open' : 'closed');
    show(open);
  });
  if (!toggle.isConnected) bar.prepend(toggle);
  show(localStorage.getItem(STORED) !== 'closed');
}
