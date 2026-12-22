'use strict';

/*
 * Visualizador de imagens das publicações.
 *
 * Qualquer imagem marcada com data-image-modal (ou dentro de .post-media,
 * .profile-post-media, .message-media ou .profile-photo-grid) abre em um
 * <dialog> nativo. Galerias ganham navegação anterior/próxima por botões,
 * teclado e contador. O clique na imagem não propaga para o card, então o
 * post não redireciona para post.html.
 */
(function () {
  var dialog = null;
  var preview = null;
  var counter = null;
  var previousButton = null;
  var nextButton = null;
  var gallery = [];
  var index = 0;
  var trigger = null;

  var GALLERY_SELECTOR =
    '.post-media, .profile-post-media, .message-media, .profile-photo-grid';

  function ensureDialog() {
    if (dialog && dialog.isConnected) return dialog;

    dialog = document.createElement('dialog');
    dialog.className = 'image-modal';
    dialog.id = 'image-modal';
    dialog.setAttribute('aria-label', 'Visualizar imagem');

    var closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'image-modal-close';
    closeButton.setAttribute('aria-label', 'Fechar imagem');
    closeButton.textContent = '\u00d7';

    previousButton = document.createElement('button');
    previousButton.type = 'button';
    previousButton.className = 'image-modal-nav image-modal-prev';
    previousButton.setAttribute('aria-label', 'Imagem anterior');
    previousButton.textContent = '\u2039';

    nextButton = document.createElement('button');
    nextButton.type = 'button';
    nextButton.className = 'image-modal-nav image-modal-next';
    nextButton.setAttribute('aria-label', 'Próxima imagem');
    nextButton.textContent = '\u203a';

    counter = document.createElement('span');
    counter.className = 'image-modal-counter';
    counter.setAttribute('aria-live', 'polite');

    preview = document.createElement('img');
    preview.className = 'image-modal-img';
    preview.alt = '';

    dialog.appendChild(closeButton);
    dialog.appendChild(previousButton);
    dialog.appendChild(preview);
    dialog.appendChild(nextButton);
    dialog.appendChild(counter);
    document.body.appendChild(dialog);

    closeButton.addEventListener('click', closeDialog);
    previousButton.addEventListener('click', showPrevious);
    nextButton.addEventListener('click', showNext);

    dialog.addEventListener('click', function (event) {
      if (event.target === dialog) closeDialog();
    });

    dialog.addEventListener('cancel', function (event) {
      event.preventDefault();
      closeDialog();
    });

    dialog.addEventListener('close', cleanup);

    dialog.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        showPrevious();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        showNext();
      }
    });

    return dialog;
  }

  function cleanup() {
    if (preview) {
      preview.removeAttribute('src');
      preview.alt = '';
    }
    gallery = [];
    index = 0;
    trigger = null;
    updateCounter();
    document.body.classList.remove('image-modal-open');
  }

  function imagesInGallery(image) {
    var scope = image && typeof image.closest === 'function'
      ? image.closest(GALLERY_SELECTOR)
      : null;
    if (!scope) return [image];
    var nodes = Array.prototype.slice.call(scope.querySelectorAll('img'));
    return nodes.filter(function (node) {
      return Boolean(node.currentSrc || node.src);
    });
  }

  function updateCounter() {
    var multiple = gallery.length > 1;
    if (previousButton) previousButton.hidden = !multiple;
    if (nextButton) nextButton.hidden = !multiple;
    if (!counter) return;
    counter.hidden = !multiple;
    counter.textContent = multiple ? index + 1 + ' / ' + gallery.length : '';
  }

  function showIndex(nextIndex) {
    if (!gallery.length) return;
    index = (nextIndex + gallery.length) % gallery.length;
    var image = gallery[index];
    if (!preview || !image) return;
    preview.src = image.currentSrc || image.src;
    preview.alt = image.alt || 'Imagem ampliada';
    updateCounter();
  }

  function showPrevious() {
    showIndex(index - 1);
  }

  function showNext() {
    showIndex(index + 1);
  }

  function openDialog(source, alt, sourceImage) {
    if (!source) return;

    var modal = ensureDialog();
    var origin = sourceImage || null;
    gallery = origin ? imagesInGallery(origin) : [];
    if (!gallery.length) gallery = origin ? [origin] : [];

    var found = -1;
    for (var i = 0; i < gallery.length; i += 1) {
      if (gallery[i] === origin) {
        found = i;
        break;
      }
    }
    if (found === -1) {
      for (var j = 0; j < gallery.length; j += 1) {
        var candidate = gallery[j];
        if ((candidate.currentSrc || candidate.src) === source) {
          found = j;
          break;
        }
      }
    }

    index = found === -1 ? 0 : found;
    trigger = origin;

    preview.src = source;
    preview.alt = alt || 'Imagem ampliada';
    updateCounter();

    if (typeof modal.showModal === 'function') {
      if (!modal.open) modal.showModal();
    } else {
      modal.setAttribute('open', 'open');
    }

    document.body.classList.add('image-modal-open');

    var closeButton = modal.querySelector('.image-modal-close');
    if (closeButton && typeof closeButton.focus === 'function') closeButton.focus();
  }

  function closeDialog() {
    if (!dialog) return;

    if (typeof dialog.close === 'function' && dialog.open) {
      dialog.close();
    } else {
      dialog.removeAttribute('open');
    }

    cleanup();

    if (trigger && typeof trigger.focus === 'function' && trigger.isConnected) {
      try {
        trigger.focus({ preventScroll: true });
      } catch (error) {
        trigger.focus();
      }
    }
  }

  function imageFromEvent(event) {
    var target = event.target;
    if (!target || typeof target.closest !== 'function') return null;
    return target.closest(
      'img[data-image-modal], .post-media img, .profile-post-media img, ' +
        '.message-media img, .profile-photo-grid img'
    );
  }

  document.addEventListener(
    'click',
    function (event) {
      var image = imageFromEvent(event);
      if (!image) return;

      event.preventDefault();
      event.stopPropagation();
      openDialog(image.currentSrc || image.src, image.alt, image);
    },
    true
  );

  document.addEventListener(
    'keydown',
    function (event) {
      if (event.key === 'Escape' && dialog && dialog.open) {
        event.preventDefault();
        event.stopPropagation();
        closeDialog();
        return;
      }

      if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return;

      var image = imageFromEvent(event);
      if (!image) return;

      event.preventDefault();
      event.stopPropagation();
      openDialog(image.currentSrc || image.src, image.alt, image);
    },
    true
  );

  // Garante acessibilidade para imagens já presentes ou inseridas depois.
  function enhance(root) {
    var scope = root && typeof root.querySelectorAll === 'function' ? root : document;
    scope
      .querySelectorAll(
        '.post-media img, .profile-post-media img, .message-media img, ' +
          '.profile-photo-grid img'
      )
      .forEach(function (image) {
        image.dataset.imageModal = 'true';
        if (!image.hasAttribute('tabindex')) image.tabIndex = 0;
        if (!image.hasAttribute('role')) image.setAttribute('role', 'button');
        if (!image.hasAttribute('aria-label')) {
          image.setAttribute(
            'aria-label',
            image.alt ? 'Ampliar imagem: ' + image.alt : 'Ampliar imagem'
          );
        }
      });
  }

  window.onposttImageViewer = {
    open: openDialog,
    close: closeDialog,
    enhance: enhance,
  };

  function init() {
    enhance();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
