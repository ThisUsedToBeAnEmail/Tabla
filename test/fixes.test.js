/**
 * Tabla fixes for 1.0.5. Each failed on 1.0.4.
 */
TablaTest.describe('Tabla 1.0.5 fixes', function() {
  var expect = TablaTest.expect;

  var columns = [{ data: 'name', title: 'Name' }, { data: 'pos', title: 'Pos' }];

  function box() {
    var el = document.createElement('div');
    document.body.appendChild(el);
    return el;
  }

  function done(t, el) {
    t.destroy();
    el.parentNode.removeChild(el);
  }

  TablaTest.describe('bug 6: onRowClick on a mouse click', function() {
    TablaTest.it('fires for a click on a row, with that row\'s data', function() {
      var el = box(), got = [];
      var t = Tabla.init(el, {
        columns: columns,
        data: [{ id: 1, name: 'A', pos: 'GK' }, { id: 2, name: 'B', pos: 'FW' }],
        onRowClick: function(row) { got.push(row.name); }
      });
      el.querySelectorAll('tbody tr')[1].querySelector('td').click();
      done(t, el);
      expect(got.length).toBe(1);
      expect(got[0]).toBe('B');
    });

    TablaTest.it('fires and selects when selection is on', function() {
      var el = box(), got = [];
      var t = Tabla.init(el, {
        columns: columns,
        data: [{ id: 1, name: 'A', pos: 'GK' }],
        selectable: 'single',
        onRowClick: function(row) { got.push(row.name); }
      });
      el.querySelector('tbody tr td').click();
      var selected = t.getSelectedData ? t.getSelectedData() : [];
      done(t, el);
      expect(got.length).toBe(1);
      expect(selected.length).toBe(1);
    });

    TablaTest.it('does not fire for a button, link or [data-action] in the row', function() {
      var el = box(), got = 0;
      var t = Tabla.init(el, {
        columns: [{ data: 'name', title: 'Name', render: function(v) { return '<button type="button">' + v + '</button><a href="#x">l</a><span data-action="go">g</span>'; } }],
        data: [{ id: 1, name: 'A' }],
        onRowClick: function() { got++; }
      });
      var row = el.querySelector('tbody tr');
      row.querySelector('button').click();
      row.querySelector('[data-action]').click();
      var a = row.querySelector('a');
      a.addEventListener('click', function(e) { e.preventDefault(); });
      a.click();
      done(t, el);
      expect(got).toBe(0);
    });
  });

  TablaTest.describe('bug 7: rowId', function() {
    TablaTest.it('selects by the key rowId names', function() {
      var el = box();
      var t = Tabla.init(el, {
        columns: columns,
        data: [{ player_id: 'p9', name: 'A', pos: 'FW' }, { player_id: 'p4', name: 'B', pos: 'DF' }],
        rowId: 'player_id',
        selectable: 'multi'
      });
      var rows = el.querySelectorAll('tbody tr');
      var ids = [rows[0].getAttribute('data-id'), rows[1].getAttribute('data-id')];
      rows[1].querySelector('td:last-child').click();
      var selected = t.getSelectedData();
      done(t, el);
      expect(ids.join(',')).toBe('p9,p4');
      expect(selected.length).toBe(1);
      expect(selected[0].name).toBe('B');
    });

    TablaTest.it('takes a function of the row', function() {
      var el = box();
      var t = Tabla.init(el, {
        columns: columns,
        data: [{ club: 'TH', no: 7, name: 'A', pos: 'FW' }],
        rowId: function(r) { return r.club + '-' + r.no; },
        selectable: 'single'
      });
      var id = el.querySelector('tbody tr').getAttribute('data-id');
      done(t, el);
      expect(id).toBe('TH-7');
    });
  });

  TablaTest.describe('bug 8: ajaxUrl with serverSide', function() {
    TablaTest.it('stays server-side, with ajaxUrl as its ajax', function() {
      var el = box(), warn = console.warn;
      console.warn = function() {};
      var t;
      try {
        t = Tabla.init(el, { columns: columns, serverSide: true, ajaxUrl: '/api/no-such-rows' });
      } finally {
        console.warn = warn;
      }
      var serverSide = t.config.serverSide, url = t.config.ajax && t.config.ajax.url;
      done(t, el);
      expect(serverSide).toBe(true);
      expect(url).toBe('/api/no-such-rows');
    });
  });
});
