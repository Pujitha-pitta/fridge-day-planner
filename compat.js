// Support for the older browsers built into some fridges. Loaded first, and written in
// old-style JavaScript on purpose so that it still runs where the rest of the app cannot.
(function () {
  if (window.Element && !Element.prototype.replaceChildren) {
    var replaceChildren = function () {
      while (this.firstChild) this.removeChild(this.firstChild);
      for (var i = 0; i < arguments.length; i++) {
        var child = arguments[i];
        this.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
      }
    };
    Element.prototype.replaceChildren = replaceChildren;
    if (window.DocumentFragment) DocumentFragment.prototype.replaceChildren = replaceChildren;
  }

  // Before Chrome 84, "gap" works in grids but not in flex rows. Mark the page so styles.css can add margins.
  var probe = document.createElement('div');
  probe.style.display = 'flex';
  probe.style.flexDirection = 'column';
  probe.style.rowGap = '1px';
  probe.appendChild(document.createElement('div'));
  probe.appendChild(document.createElement('div'));
  document.documentElement.appendChild(probe);
  if (probe.scrollHeight !== 1) document.documentElement.className += ' no-flex-gap';
  document.documentElement.removeChild(probe);

  // app.js sets plannerReady when it finishes. If it never does, say so instead of showing a dead page.
  document.addEventListener('DOMContentLoaded', function () {
    if (window.plannerReady) return;
    var note = document.createElement('p');
    note.id = 'old-browser-note';
    note.setAttribute('role', 'alert');
    note.style.cssText = 'margin:0 0 16px;padding:16px;border:2px solid #b3541a;border-radius:12px;background:#fff3e0;color:#4a2a00;font:600 18px sans-serif';
    note.appendChild(document.createTextNode('The planner could not start in this browser, which may be too old. Open it on a phone or tablet instead.'));
    document.body.insertBefore(note, document.body.firstChild);
  });
})();
