const video = document.querySelector('video');
const list = document.querySelector('.chapters');
const buttons = [...list.querySelectorAll('button')];
const highlight = () => {
  const current = buttons.filter(button => Number(button.dataset.at) <= video.currentTime).pop();
  for (const button of buttons) {
    if (button === current) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  }
};
for (const button of buttons) {
  button.addEventListener('click', () => {
    video.currentTime = Number(button.dataset.at);
    video.play().catch(() => video.focus());
    video.scrollIntoView({block: 'nearest'});
  });
}
video.addEventListener('timeupdate', highlight);
highlight();
list.hidden = false;
