/**
 * Tests for Tabla.Fuzzy
 * Fuzzy String Matching Utility
 */
TablaTest.describe('Tabla.Fuzzy', function() {
  var expect = TablaTest.expect;

  TablaTest.describe('Module Structure', function() {
    TablaTest.it('Tabla.Fuzzy exists', function() {
      expect(Tabla.Fuzzy !== undefined).toBe(true);
    });

    TablaTest.it('has match method', function() {
      expect(typeof Tabla.Fuzzy.match).toBe('function');
    });

    TablaTest.it('has search method', function() {
      expect(typeof Tabla.Fuzzy.search).toBe('function');
    });

    TablaTest.it('has substring method', function() {
      expect(typeof Tabla.Fuzzy.substring).toBe('function');
    });

    TablaTest.it('has tokenMatch method', function() {
      expect(typeof Tabla.Fuzzy.tokenMatch).toBe('function');
    });

    TablaTest.it('has create factory method', function() {
      expect(typeof Tabla.Fuzzy.create).toBe('function');
    });

    TablaTest.it('exposes DEFAULTS', function() {
      expect(Tabla.Fuzzy.DEFAULTS !== undefined).toBe(true);
      expect(typeof Tabla.Fuzzy.DEFAULTS.threshold).toBe('number');
    });

    TablaTest.it('DEFAULTS has expected properties', function() {
      expect(Tabla.Fuzzy.DEFAULTS.threshold).toBe(0.3);
      expect(Tabla.Fuzzy.DEFAULTS.caseSensitive).toBe(false);
      expect(Tabla.Fuzzy.DEFAULTS.tokenize).toBe(false);
      expect(Tabla.Fuzzy.DEFAULTS.matchAllTokens).toBe(false);
    });
  });

  TablaTest.describe('match() - Basic', function() {
    TablaTest.it('returns null for empty query', function() {
      expect(Tabla.Fuzzy.match('', 'hello')).toBe(null);
    });

    TablaTest.it('returns null for empty text', function() {
      expect(Tabla.Fuzzy.match('hello', '')).toBe(null);
    });

    TablaTest.it('returns null for null query', function() {
      expect(Tabla.Fuzzy.match(null, 'hello')).toBe(null);
    });

    TablaTest.it('returns null for null text', function() {
      expect(Tabla.Fuzzy.match('hello', null)).toBe(null);
    });

    TablaTest.it('returns object with score and matches for valid input', function() {
      var result = Tabla.Fuzzy.match('hello', 'hello');
      expect(result !== null).toBe(true);
      expect(typeof result.score).toBe('number');
      expect(Array.isArray(result.matches)).toBe(true);
    });
  });

  TablaTest.describe('match() - Exact Match', function() {
    TablaTest.it('returns score of 1 for exact match', function() {
      var result = Tabla.Fuzzy.match('hello', 'hello');
      expect(result.score).toBe(1);
    });

    TablaTest.it('returns all character positions for exact match', function() {
      var result = Tabla.Fuzzy.match('hello', 'hello');
      expect(result.matches.length).toBe(5);
    });

    TablaTest.it('match positions are [index, index] tuples', function() {
      var result = Tabla.Fuzzy.match('hi', 'hi');
      expect(result.matches[0][0]).toBe(0);
      expect(result.matches[0][1]).toBe(0);
      expect(result.matches[1][0]).toBe(1);
      expect(result.matches[1][1]).toBe(1);
    });
  });

  TablaTest.describe('match() - Substring Match', function() {
    TablaTest.it('matches substring at start', function() {
      var result = Tabla.Fuzzy.match('hel', 'hello');
      expect(result !== null).toBe(true);
      expect(result.score > 0.7).toBe(true);
    });

    TablaTest.it('matches substring in middle', function() {
      var result = Tabla.Fuzzy.match('ell', 'hello');
      expect(result !== null).toBe(true);
      expect(result.score > 0.7).toBe(true);
    });

    TablaTest.it('matches substring at end', function() {
      var result = Tabla.Fuzzy.match('llo', 'hello');
      expect(result !== null).toBe(true);
      expect(result.score > 0.7).toBe(true);
    });

    TablaTest.it('earlier substrings score higher', function() {
      var startResult = Tabla.Fuzzy.match('hel', 'hello world');
      var endResult = Tabla.Fuzzy.match('rld', 'hello world');
      expect(startResult.score > endResult.score).toBe(true);
    });
  });

  TablaTest.describe('match() - Fuzzy Match', function() {
    TablaTest.it('matches non-consecutive characters', function() {
      var result = Tabla.Fuzzy.match('hlo', 'hello');
      expect(result !== null).toBe(true);
      expect(result.matches.length).toBe(3);
    });

    TablaTest.it('returns null when characters not found', function() {
      expect(Tabla.Fuzzy.match('xyz', 'hello')).toBe(null);
    });

    TablaTest.it('returns null when query longer than text', function() {
      expect(Tabla.Fuzzy.match('hello world', 'hello')).toBe(null);
    });

    TablaTest.it('consecutive matches score higher than spread matches', function() {
      var consecutive = Tabla.Fuzzy.match('hel', 'hello world');
      var spread = Tabla.Fuzzy.match('hod', 'hello world');
      expect(consecutive !== null).toBe(true);
      expect(spread !== null).toBe(true);
      expect(consecutive.score > spread.score).toBe(true);
    });
  });

  TablaTest.describe('match() - Case Sensitivity', function() {
    TablaTest.it('is case-insensitive by default', function() {
      var result = Tabla.Fuzzy.match('HELLO', 'hello');
      expect(result !== null).toBe(true);
      expect(result.score).toBe(1);
    });

    TablaTest.it('respects caseSensitive option', function() {
      var result = Tabla.Fuzzy.match('HELLO', 'hello', { caseSensitive: true });
      expect(result).toBe(null);
    });

    TablaTest.it('matches when case matches with caseSensitive', function() {
      var result = Tabla.Fuzzy.match('hello', 'hello', { caseSensitive: true });
      expect(result !== null).toBe(true);
      expect(result.score).toBe(1);
    });
  });

  TablaTest.describe('search() - Basic', function() {
    TablaTest.it('returns empty array for empty query', function() {
      var items = [{ name: 'Apple' }];
      var results = Tabla.Fuzzy.search('', items, { keys: ['name'] });
      expect(Array.isArray(results)).toBe(true);
      expect(results.length).toBe(0);
    });

    TablaTest.it('returns empty array for empty items', function() {
      var results = Tabla.Fuzzy.search('apple', [], { keys: ['name'] });
      expect(results.length).toBe(0);
    });

    TablaTest.it('returns empty array for null items', function() {
      var results = Tabla.Fuzzy.search('apple', null, { keys: ['name'] });
      expect(results.length).toBe(0);
    });
  });

  TablaTest.describe('search() - Object Arrays', function() {
    var items = [
      { id: 1, name: 'Apple', category: 'Fruit' },
      { id: 2, name: 'Banana', category: 'Fruit' },
      { id: 3, name: 'Carrot', category: 'Vegetable' }
    ];

    TablaTest.it('searches by specified keys', function() {
      var results = Tabla.Fuzzy.search('app', items, { keys: ['name'] });
      expect(results.length).toBe(1);
      expect(results[0].item.name).toBe('Apple');
    });

    TablaTest.it('result includes item reference', function() {
      var results = Tabla.Fuzzy.search('banana', items, { keys: ['name'] });
      expect(results[0].item).toBe(items[1]);
    });

    TablaTest.it('result includes original index', function() {
      var results = Tabla.Fuzzy.search('carrot', items, { keys: ['name'] });
      expect(results[0].index).toBe(2);
    });

    TablaTest.it('result includes score', function() {
      var results = Tabla.Fuzzy.search('apple', items, { keys: ['name'] });
      expect(typeof results[0].score).toBe('number');
      expect(results[0].score > 0).toBe(true);
    });

    TablaTest.it('result includes matched key', function() {
      var results = Tabla.Fuzzy.search('fruit', items, { keys: ['category'] });
      expect(results[0].key).toBe('category');
    });

    TablaTest.it('searches multiple keys', function() {
      var results = Tabla.Fuzzy.search('fruit', items, { keys: ['name', 'category'] });
      expect(results.length).toBe(2); // Apple and Banana both have category: Fruit
    });
  });

  TablaTest.describe('search() - String Arrays', function() {
    var items = ['apple', 'banana', 'cherry', 'date'];

    TablaTest.it('searches plain string arrays', function() {
      var results = Tabla.Fuzzy.search('ban', items);
      expect(results.length).toBe(1);
      expect(results[0].item).toBe('banana');
    });

    TablaTest.it('returns index for string arrays', function() {
      var results = Tabla.Fuzzy.search('cherry', items);
      expect(results[0].index).toBe(2);
    });
  });

  TablaTest.describe('search() - Options', function() {
    var items = [
      { name: 'Apple' },
      { name: 'Apricot' },
      { name: 'Banana' }
    ];

    TablaTest.it('respects threshold option', function() {
      var results = Tabla.Fuzzy.search('xyz', items, {
        keys: ['name'],
        threshold: 0.5
      });
      expect(results.length).toBe(0);
    });

    TablaTest.it('respects limit option', function() {
      var results = Tabla.Fuzzy.search('a', items, {
        keys: ['name'],
        threshold: 0.1,
        limit: 1
      });
      expect(results.length).toBe(1);
    });

    TablaTest.it('sorts results by score descending', function() {
      var results = Tabla.Fuzzy.search('ap', items, {
        keys: ['name'],
        threshold: 0.1
      });
      expect(results.length >= 2).toBe(true);
      for (var i = 1; i < results.length; i++) {
        expect(results[i - 1].score >= results[i].score).toBe(true);
      }
    });

    TablaTest.it('uses custom getText function', function() {
      var results = Tabla.Fuzzy.search('apple', items, {
        getText: function(item) { return item.name; }
      });
      expect(results.length).toBe(1);
      expect(results[0].item.name).toBe('Apple');
    });
  });

  TablaTest.describe('search() - Nested Properties', function() {
    var items = [
      { user: { name: 'John Smith', email: 'john@example.com' } },
      { user: { name: 'Jane Doe', email: 'jane@example.com' } }
    ];

    TablaTest.it('searches nested properties with dot notation', function() {
      var results = Tabla.Fuzzy.search('john', items, { keys: ['user.name'] });
      expect(results.length).toBe(1);
      expect(results[0].item.user.name).toBe('John Smith');
    });

    TablaTest.it('searches multiple nested properties', function() {
      var results = Tabla.Fuzzy.search('jane', items, { keys: ['user.name', 'user.email'] });
      expect(results.length).toBe(1);
    });
  });

  TablaTest.describe('search() - Array Fields', function() {
    var items = [
      { name: 'Apple', tags: ['fruit', 'red', 'sweet'] },
      { name: 'Carrot', tags: ['vegetable', 'orange'] }
    ];

    TablaTest.it('searches array fields', function() {
      var results = Tabla.Fuzzy.search('red', items, { keys: ['tags'] });
      expect(results.length).toBe(1);
      expect(results[0].item.name).toBe('Apple');
    });

    TablaTest.it('key includes array index for array matches', function() {
      var results = Tabla.Fuzzy.search('vegetable', items, { keys: ['tags'] });
      expect(results[0].key.indexOf('tags[') === 0).toBe(true);
    });
  });

  TablaTest.describe('substring()', function() {
    TablaTest.it('returns null for no match', function() {
      expect(Tabla.Fuzzy.substring('xyz', 'hello')).toBe(null);
    });

    TablaTest.it('returns match with positions', function() {
      var result = Tabla.Fuzzy.substring('ell', 'hello');
      expect(result !== null).toBe(true);
      expect(result.matches.length).toBe(3);
    });

    TablaTest.it('positions start at correct index', function() {
      var result = Tabla.Fuzzy.substring('ell', 'hello');
      expect(result.matches[0][0]).toBe(1); // 'ell' starts at index 1
    });

    TablaTest.it('is case-insensitive by default', function() {
      var result = Tabla.Fuzzy.substring('ELL', 'hello');
      expect(result !== null).toBe(true);
    });

    TablaTest.it('respects caseSensitive option', function() {
      var result = Tabla.Fuzzy.substring('ELL', 'hello', { caseSensitive: true });
      expect(result).toBe(null);
    });
  });

  TablaTest.describe('tokenMatch()', function() {
    TablaTest.it('handles single token', function() {
      var result = Tabla.Fuzzy.tokenMatch('hello', 'hello world');
      expect(result !== null).toBe(true);
      expect(result.score > 0.5).toBe(true);
    });

    TablaTest.it('handles multiple tokens', function() {
      var result = Tabla.Fuzzy.tokenMatch('hello world', 'hello world');
      expect(result !== null).toBe(true);
      expect(result.tokenMatches).toBe(2);
      expect(result.tokenCount).toBe(2);
    });

    TablaTest.it('matches partial tokens', function() {
      var result = Tabla.Fuzzy.tokenMatch('hel wor', 'hello world');
      expect(result !== null).toBe(true);
    });

    TablaTest.it('returns null when all tokens required but one missing', function() {
      var result = Tabla.Fuzzy.tokenMatch('hello xyz', 'hello world', { matchAllTokens: true });
      expect(result).toBe(null);
    });

    TablaTest.it('matches partial when matchAllTokens is false', function() {
      var result = Tabla.Fuzzy.tokenMatch('hello xyz', 'hello world', { matchAllTokens: false });
      expect(result !== null).toBe(true);
    });
  });

  TablaTest.describe('create()', function() {
    TablaTest.it('creates instance with match method', function() {
      var matcher = Tabla.Fuzzy.create();
      expect(typeof matcher.match).toBe('function');
    });

    TablaTest.it('creates instance with search method', function() {
      var matcher = Tabla.Fuzzy.create();
      expect(typeof matcher.search).toBe('function');
    });

    TablaTest.it('creates instance with substring method', function() {
      var matcher = Tabla.Fuzzy.create();
      expect(typeof matcher.substring).toBe('function');
    });

    TablaTest.it('uses configured defaults', function() {
      var matcher = Tabla.Fuzzy.create({ caseSensitive: true });
      var result = matcher.match('HELLO', 'hello');
      expect(result).toBe(null);
    });

    TablaTest.it('allows override at call time', function() {
      var matcher = Tabla.Fuzzy.create({ caseSensitive: true });
      var result = matcher.match('HELLO', 'hello', { caseSensitive: false });
      expect(result !== null).toBe(true);
    });
  });
});
