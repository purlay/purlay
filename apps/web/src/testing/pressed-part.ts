/**
 * A part of the page that is pressed, added to the body beside the screen under test: a button that runs `act` on its click and,
 * where `stubborn`, stops the press's events there, as a board card and a row of My work do with theirs.
 */
export const pressedPart = (
  act: () => void = () => undefined,
  { stubborn = false }: { readonly stubborn?: boolean } = {},
): HTMLButtonElement => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'A part of the page';
  if (stubborn) {
    for (const type of ['mousedown', 'mouseup', 'pointerup', 'click']) {
      button.addEventListener(type, (event) => {
        event.stopPropagation();
      });
    }
  }
  button.addEventListener('click', act);
  document.body.append(button);
  return button;
};
