/**
 * Tests for Tabla's stacked cards
 * responsive: { stack: N } draws rows as cards below N px of container width
 */
TablaTest.describe('Tabla stacked cards', function() {
  var expect = TablaTest.expect;

  var columns = [
    { data: 'name', title: 'Player', responsivePriority: 1 },
    { data: 'pos', title: 'Pos', responsivePriority: 2 },
    { data: 'rating', title: 'Rating', responsivePriority: 3 }
  ];
  var data = [{ id: 1, name: 'A. Player', pos: 'FW', rating: 14 }, { id: 2, name: 'B. Player', pos: 'MF', rating: 12 }];

  // the labels are written by a MutationObserver, after the rows land and before paint
  function tick() {
    return new Promise(function(resolve) { setTimeout(resolve, 0); });
  }

  function box(width) {
    var el = document.createElement('div');
    el.style.width = width + 'px';
    document.body.appendChild(el);
    return el;
  }

  TablaTest.describe('Without stack (mark 4)', function() {
    TablaTest.it('a table without stack is never marked stackable and its cells carry no labels', function() {
      var el = box(320);
      var t = Tabla.init(el, { columns: columns, data: data });
      return tick().then(function() {
        expect(el.querySelector('.tabla--stackable')).toBe(null);
        expect(el.querySelector('td[data-label]')).toBe(null);
        expect(t.isStacked()).toBe(false);
        t.destroy();
        el.parentNode.removeChild(el);
      });
    });
  });

  TablaTest.describe('With stack (mark 3)', function() {
    TablaTest.it('stacks in a narrow container, with a label on every cell and the most important column as the title', function() {
      var el = box(320);
      var t = Tabla.init(el, { columns: columns, data: data, responsive: { stack: 480 } });
      expect(t.isStacked()).toBe(true);
      expect(el.querySelector('.tabla--stacked') !== null).toBe(true);
      return tick().then(function() {
        var cells = el.querySelectorAll('tbody tr:first-child td[data-label]');
        var labels = Array.prototype.map.call(cells, function(td) { return td.getAttribute('data-label'); });
        expect(labels.indexOf('Pos') >= 0 && labels.indexOf('Rating') >= 0).toBe(true);
        var title = el.querySelector('tbody tr:first-child td.tabla-card-title');
        expect(title && title.textContent.trim()).toBe('A. Player');
        t.destroy();
        el.parentNode.removeChild(el);
      });
    });

    TablaTest.it('is the ordinary table in a wide container', function() {
      var el = box(900);
      var t = Tabla.init(el, { columns: columns, data: data, responsive: { stack: 480 } });
      expect(t.isStacked()).toBe(false);
      expect(el.querySelector('.tabla--stacked')).toBe(null);
      t.destroy();
      el.parentNode.removeChild(el);
    });

    TablaTest.it('still sorts from the header while stacked', function() {
      var el = box(320);
      var t = Tabla.init(el, { columns: columns, data: data, responsive: { stack: 480 } });
      var th = el.querySelectorAll('thead th.tabla-sortable');
      var first;
      th[th.length - 1].click();
      return tick().then(function() {
        first = el.querySelector('tbody tr:first-child td.tabla-card-title').textContent.trim();
        th[th.length - 1].click();
        return tick();
      }).then(function() {
        var again = el.querySelector('tbody tr:first-child td.tabla-card-title').textContent.trim();
        expect(first !== again).toBe(true);
        t.destroy();
        el.parentNode.removeChild(el);
      });
    });
  });
});
