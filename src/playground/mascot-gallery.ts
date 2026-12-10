interface MascotGalleryOptions {
  container: HTMLElement;
}

/**
 * Playground page with the saved 3D looks of Blok.
 * @param options - gallery options
 */
export const renderMascotGallery = ({ container }: MascotGalleryOptions): void => {
  const header = document.createElement('div');
  const title = document.createElement('h2');
  const note = document.createElement('p');
  const frame = document.createElement('iframe');

  header.setAttribute('data-mascot-header', '');
  title.textContent = 'Mascots';
  note.textContent = 'Saved 3D looks of Blok. Drag one to turn him, press him to dent him, and download or copy a picture.';
  header.append(title, note);

  frame.setAttribute('data-mascot-frame', '');
  frame.title = 'Saved 3D looks of Blok';
  frame.setAttribute('referrerpolicy', 'no-referrer');
  // The frame owns WebGL and three.js, so the playground loads neither until this page opens.
  frame.src = '/src/playground/mascots-frame.html';

  container.append(header, frame);
};
