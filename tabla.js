/**
 * Tabla - a data table for the browser
 *
 * One script and one stylesheet. Sorting, searching, paging, selection, filters,
 * column profiles, aggregations, conditional formatting, live rows, export and
 * keyboard navigation, from an array or from a server.
 *
 * Usage:
 *   var table = Tabla.init('#people', {
 *     columns: [
 *       { data: 'id', title: 'ID' },
 *       { data: 'name', title: 'Name' }
 *     ],
 *     ajax: { url: '/api/people' }
 *   });
 *
 * @version 0.1.0
 * @license MIT
 */
(function(window, document) {
	'use strict';

	var VERSION = '0.1.0';

	// =========================================================================
	// Console
	// =========================================================================

	var settings = {
		debug: false                         // logDebug() writes only while this is on
	};

	function logDebug() {
		if (settings.debug && window.console) {
			console.log.apply(console, arguments);
		}
	}

	// A warning or an error goes to the console and out as an event, so a page can
	// collect what its tables report: Tabla.on('tabla:warning', function(record) { ... })
	var reporting = false;

	function report(level, args) {
		if (reporting || typeof Bus === 'undefined') { return; }
		reporting = true;
		try {
			Bus.emit(level === 'error' ? 'tabla:error' : 'tabla:warning', {
				level: level,
				message: args.length ? String(args[0]) : '',
				args: args
			});
		} finally {
			reporting = false;
		}
	}

	function logWarn() {
		if (window.console) {
			console.warn.apply(console, arguments);
		}
		report('warning', Array.prototype.slice.call(arguments));
	}

	function logError() {
		if (window.console) {
			console.error.apply(console, arguments);
		}
		report('error', Array.prototype.slice.call(arguments));
	}

	function own(obj, key) {
		return Object.prototype.hasOwnProperty.call(obj, key);
	}

	// =========================================================================
	// Text
	// =========================================================================

	// Every string a table shows is asked for by key with its English beside it:
	//     translate('table.all', 'All')
	//     translate('table.rows', { one: '{count} row', other: '{count} rows' }, { count: n })
	// Tabla.locale(code, messages) supplies another language's strings by the same keys.

	var locale = {
		code: null,                          // BCP 47 tag, null for the browser's own
		messages: {}                         // key -> string, or plural forms { one, other, ... }
	};

	var localeCatalog = {};                  // code -> messages, filled by addLocale()

	var localeListeners = [];

	function localeCode() {
		return locale.code || undefined;
	}

	function pluralForm(count) {
		if (typeof count !== 'number' || isNaN(count)) {
			return 'other';
		}
		if (window.Intl && typeof Intl.PluralRules === 'function') {
			try {
				return new Intl.PluralRules(localeCode()).select(count);
			} catch (e) {
				// an unknown tag: the English rule below
			}
		}
		return count === 1 ? 'one' : 'other';
	}

	function interpolate(msg, params) {
		if (!params) {
			return msg;
		}
		return msg.replace(/\{(\w+)\}/g, function(whole, name) {
			return own(params, name) && params[name] !== undefined && params[name] !== null ? String(params[name]) : whole;
		});
	}

	/**
	 * A user-facing string in the active language
	 * @param {string} key - Message key, e.g. 'table.all'
	 * @param {string|Object} [fallback] - The English text, or plural forms { one, other }
	 * @param {Object} [params] - Values for {placeholders}; params.count picks a plural form
	 * @returns {string}
	 */
	function translate(key, fallback, params) {
		var msg = own(locale.messages, key) ? locale.messages[key] : fallback;
		if (msg === undefined || msg === null) {
			msg = key;
		}
		if (msg && typeof msg === 'object') {
			var form = pluralForm(params ? params.count : NaN);
			if (msg[form] !== undefined) {
				msg = msg[form];
			} else if (msg.other !== undefined) {
				msg = msg.other;
			} else {
				msg = key;
			}
		}
		return interpolate(String(msg), params);
	}

	/**
	 * Default options that speak the active language: each property reads as its
	 * getter's result until it is assigned a value of its own
	 * @param {Object} obj - The defaults object
	 * @param {Object} getters - { prop: function() { return translate(...); } }
	 * @returns {Object} obj
	 */
	function lazyText(obj, getters) {
		Object.keys(getters).forEach(function(prop) {
			var value, assigned = false, get = getters[prop];
			Object.defineProperty(obj, prop, {
				enumerable: true,
				configurable: true,
				get: function() { return assigned ? value : get(); },
				set: function(v) { value = v; assigned = true; }
			});
		});
		return obj;
	}

	function formatNumber(n) {
		try {
			return Number(n).toLocaleString(localeCode());
		} catch (e) {
			return String(n);
		}
	}

	function onLocaleChange(handler) {
		localeListeners.push(handler);
		return function() {
			var at = localeListeners.indexOf(handler);
			if (at !== -1) {
				localeListeners.splice(at, 1);
			}
		};
	}

	/**
	 * Read or set the language
	 * @param {string} [code] - BCP 47 tag ('fr', 'pt-BR'), or null for the browser's own
	 * @param {Object} [messages] - key -> string or plural forms, merged over what is set
	 * @returns {string|null} The active tag
	 */
	function setLocale(code, messages) {
		if (arguments.length === 0) {
			return locale.code;
		}
		if (code !== locale.code) {
			locale.messages = {};
			// what addLocale() holds for the tag, or for its language ('fr' for 'fr-CA')
			var known = code ? (localeCatalog[code] || localeCatalog[String(code).split('-')[0]]) : null;
			if (known) {
				Object.keys(known).forEach(function(key) {
					locale.messages[key] = known[key];
				});
			}
		}
		locale.code = code || null;
		if (messages) {
			Object.keys(messages).forEach(function(key) {
				locale.messages[key] = messages[key];
			});
		}
		localeListeners.slice().forEach(function(handler) {
			try {
				handler(locale.code);
			} catch (e) {
				logError('[Tabla] locale listener error:', e);
			}
		});
		return locale.code;
	}

	/**
	 * Keep a language's strings for Tabla.locale(code) to switch to
	 * @param {string} code - BCP 47 tag
	 * @param {Object} messages - key -> string or plural forms
	 */
	function addLocale(code, messages) {
		if (!code || !messages) { return; }
		localeCatalog[code] = Object.assign(localeCatalog[code] || {}, messages);
		if (locale.code === code) {
			setLocale(code, messages);
		}
	}

	function escapeHtml(value) {
		if (value === null || value === undefined) {
			return '';
		}
		return String(value)
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;')
			.replace(/'/g, '&#39;');
	}

	// =========================================================================
	// Elements
	// =========================================================================

	/**
	 * One element with chainable methods. `el` is the element itself.
	 * @param {HTMLElement} element
	 */
	function ElementWrapper(element) {
		this.el = element;
	}

	function toNode(child) {
		if (typeof child === 'string' || typeof child === 'number') {
			return document.createTextNode(String(child));
		}
		if (child instanceof ElementWrapper) {
			return child.el;
		}
		if (child && child.el) {
			return child.el;
		}
		return child;
	}

	function eachClass(args, fn) {
		for (var i = 0; i < args.length; i++) {
			if (!args[i]) { continue; }
			var names = String(args[i]).trim().split(/\s+/);
			for (var j = 0; j < names.length; j++) {
				if (names[j]) { fn(names[j]); }
			}
		}
	}

	ElementWrapper.prototype = {
		classAdd: function() {
			var el = this.el;
			if (el) { eachClass(arguments, function(name) { el.classList.add(name); }); }
			return this;
		},

		classRemove: function() {
			var el = this.el;
			if (el) { eachClass(arguments, function(name) { el.classList.remove(name); }); }
			return this;
		},

		classToggle: function(value, condition) {
			if (value && this.el) {
				if (arguments.length > 1) {
					this.el.classList.toggle(value, !!condition);
				} else {
					this.el.classList.toggle(value);
				}
			}
			return this;
		},

		classHas: function(value) {
			return this.el ? this.el.classList.contains(value) : false;
		},

		hasClass: function(value) {
			return this.classHas(value);
		},

		attr: function(name, value) {
			if (!this.el) { return this; }
			if (typeof name === 'object' && name !== null) {
				for (var key in name) {
					if (own(name, key)) { this.attr(key, name[key]); }
				}
				return this;
			}
			if (arguments.length === 1) {
				return this.el.getAttribute(name);
			}
			if (value === null || value === undefined || value === false) {
				this.el.removeAttribute(name);
			} else {
				this.el.setAttribute(name, value === true ? '' : value);
			}
			return this;
		},

		attrRemove: function(name) {
			if (this.el) { this.el.removeAttribute(name); }
			return this;
		},

		attrToggle: function(name, condition, value) {
			if (this.el) {
				if (condition) {
					this.el.setAttribute(name, arguments.length > 2 ? value : '');
				} else {
					this.el.removeAttribute(name);
				}
			}
			return this;
		},

		aria: function(name, value) {
			return this.attr('aria-' + name, value);
		},

		data: function(name, value) {
			if (!this.el) { return this; }
			var camel = name.replace(/-([a-z])/g, function(g) { return g[1].toUpperCase(); });
			if (arguments.length === 1) {
				var found = this.el.dataset[camel];
				return found !== undefined ? found : null;
			}
			this.el.dataset[camel] = value;
			return this;
		},

		id: function(value) {
			if (this.el && value !== null && value !== undefined) { this.el.id = value; }
			return this;
		},

		'class': function(value) {
			if (this.el && value !== null && value !== undefined) { this.el.className = value; }
			return this;
		},

		style: function(styles, value) {
			if (!this.el || !styles) { return this; }
			var el = this.el;
			function put(prop, val) {
				if (prop.indexOf('--') === 0) {
					el.style.setProperty(prop, val);
				} else {
					el.style[prop] = val;
				}
			}
			if (typeof styles === 'string') {
				put(styles, value);
			} else {
				Object.keys(styles).forEach(function(prop) { put(prop, styles[prop]); });
			}
			return this;
		},

		css: function(prop) {
			return this.el ? getComputedStyle(this.el)[prop] : '';
		},

		hide: function() {
			if (this.el) { this.el.style.display = 'none'; }
			return this;
		},

		show: function(displayValue) {
			if (this.el) { this.el.style.display = displayValue || ''; }
			return this;
		},

		toggle: function(condition) {
			if (this.el) {
				if (arguments.length > 0) {
					this.el.classList.toggle('tabla-hidden', !condition);
				} else {
					this.el.classList.toggle('tabla-hidden');
				}
			}
			return this;
		},

		on: function(event, handler, options) {
			if (this.el) { this.el.addEventListener(event, handler, options); }
			return this;
		},

		off: function(event, handler, options) {
			if (this.el) { this.el.removeEventListener(event, handler, options); }
			return this;
		},

		trigger: function(event, detail) {
			if (this.el) {
				this.el.dispatchEvent(new CustomEvent(event, { detail: detail, bubbles: true }));
			}
			return this;
		},

		html: function(content) {
			if (!this.el) { return this; }
			if (arguments.length === 0) { return this.el.innerHTML; }
			this.el.innerHTML = content;
			return this;
		},

		text: function(content) {
			if (!this.el) { return this; }
			if (arguments.length === 0) { return this.el.textContent; }
			this.el.textContent = content;
			return this;
		},

		val: function(value) {
			if (!this.el) { return this; }
			if (arguments.length === 0) { return this.el.value; }
			this.el.value = value;
			return this;
		},

		append: function() {
			if (!this.el) { return this; }
			for (var i = 0; i < arguments.length; i++) {
				if (arguments[i] === null || arguments[i] === undefined) { continue; }
				if (Array.isArray(arguments[i])) {
					this.append.apply(this, arguments[i]);
					continue;
				}
				this.el.appendChild(toNode(arguments[i]));
			}
			return this;
		},

		child: function() {
			return this.append.apply(this, arguments);
		},

		prepend: function() {
			if (!this.el) { return this; }
			for (var i = arguments.length - 1; i >= 0; i--) {
				if (arguments[i] === null || arguments[i] === undefined) { continue; }
				this.el.insertBefore(toNode(arguments[i]), this.el.firstChild);
			}
			return this;
		},

		appendTo: function(parent) {
			if (this.el) {
				var target = typeof parent === 'string' ? document.querySelector(parent) : (parent && parent.el ? parent.el : parent);
				if (target && target.appendChild) { target.appendChild(this.el); }
			}
			return this;
		},

		remove: function() {
			if (this.el && this.el.parentNode) { this.el.parentNode.removeChild(this.el); }
			return this;
		},

		empty: function() {
			if (this.el) { this.el.innerHTML = ''; }
			return this;
		},

		parent: function() {
			return this.el && this.el.parentElement ? new ElementWrapper(this.el.parentElement) : null;
		},

		find: function(selector) {
			return new ElementList(this.el ? Array.prototype.slice.call(this.el.querySelectorAll(selector)) : []);
		},

		findOne: function(selector) {
			var found = this.el ? this.el.querySelector(selector) : null;
			return found ? new ElementWrapper(found) : null;
		},

		one: function(selector) {
			return this.findOne(selector);
		},

		closest: function(selector) {
			var found = this.el ? this.el.closest(selector) : null;
			return found ? new ElementWrapper(found) : null;
		},

		next: function(selector) {
			var sibling = this.el ? this.el.nextElementSibling : null;
			while (sibling && selector && !sibling.matches(selector)) {
				sibling = sibling.nextElementSibling;
			}
			return sibling ? new ElementWrapper(sibling) : null;
		},

		prev: function(selector) {
			var sibling = this.el ? this.el.previousElementSibling : null;
			while (sibling && selector && !sibling.matches(selector)) {
				sibling = sibling.previousElementSibling;
			}
			return sibling ? new ElementWrapper(sibling) : null;
		},

		index: function() {
			if (!this.el || !this.el.parentNode) { return -1; }
			return Array.prototype.indexOf.call(this.el.parentNode.children, this.el);
		},

		get: function() {
			return this.el;
		},

		raw: function() {
			return this.el;
		},

		exists: function() {
			return this.el !== null && this.el !== undefined;
		}
	};

	/**
	 * Several elements, each handed to a callback as an ElementWrapper
	 * @param {Array} elements
	 */
	function ElementList(elements) {
		this.elements = elements || [];
		this.length = this.elements.length;
	}

	ElementList.prototype = {
		each: function(callback) {
			for (var i = 0; i < this.elements.length; i++) {
				callback.call(this.elements[i], new ElementWrapper(this.elements[i]), i);
			}
			return this;
		},

		first: function() {
			return this.get(0);
		},

		last: function() {
			return this.get(this.elements.length - 1);
		},

		get: function(index) {
			return this.elements[index] ? new ElementWrapper(this.elements[index]) : null;
		},

		at: function(index) {
			return this.get(index);
		},

		filter: function(callback) {
			var kept = [];
			for (var i = 0; i < this.elements.length; i++) {
				if (callback.call(this.elements[i], new ElementWrapper(this.elements[i]), i)) {
					kept.push(this.elements[i]);
				}
			}
			return new ElementList(kept);
		},

		map: function(callback) {
			var result = [];
			for (var i = 0; i < this.elements.length; i++) {
				result.push(callback.call(this.elements[i], new ElementWrapper(this.elements[i]), i));
			}
			return result;
		},

		on: function(event, handler, options) {
			for (var i = 0; i < this.elements.length; i++) {
				this.elements[i].addEventListener(event, handler, options);
			}
			return this;
		},

		off: function(event, handler, options) {
			for (var i = 0; i < this.elements.length; i++) {
				this.elements[i].removeEventListener(event, handler, options);
			}
			return this;
		}
	};

	['classAdd', 'classRemove', 'classToggle', 'attrRemove', 'attrToggle', 'hide', 'show', 'toggle', 'remove', 'empty'].forEach(function(method) {
		ElementList.prototype[method] = function() {
			for (var i = 0; i < this.elements.length; i++) {
				var wrapper = new ElementWrapper(this.elements[i]);
				wrapper[method].apply(wrapper, arguments);
			}
			return this;
		};
	});

	var D = {
		/**
		 * Create an element by tag name, or from an HTML string that starts with '<'
		 * @param {string} tag
		 * @param {Object} [options] - { className, id, attrs }
		 * @returns {ElementWrapper|null}
		 */
		create: function(tag, options) {
			if (!tag || typeof tag !== 'string') {
				return null;
			}
			if (tag.charAt(0) === '<') {
				var holder = document.createElement('div');
				holder.innerHTML = tag;
				return new ElementWrapper(holder.firstElementChild);
			}
			var wrapper = new ElementWrapper(document.createElement(tag));
			if (options) {
				if (options.className) { wrapper.el.className = options.className; }
				if (options.id) { wrapper.el.id = options.id; }
				if (options.attrs) { wrapper.attr(options.attrs); }
			}
			return wrapper;
		},

		/**
		 * Wrap one element: a selector's first match, or the element given
		 * @param {string|HTMLElement} selector
		 * @param {HTMLElement} [context]
		 * @returns {ElementWrapper} Chainable even when nothing matched
		 */
		one: function(selector, context) {
			if (selector && selector.nodeType) {
				return new ElementWrapper(selector);
			}
			if (!selector || typeof selector !== 'string') {
				return new ElementWrapper(null);
			}
			return new ElementWrapper((context || document).querySelector(selector));
		},

		/**
		 * Wrap every match of a selector, a NodeList, an array or one element
		 * @param {string|NodeList|Array|HTMLElement} selector
		 * @param {HTMLElement} [context]
		 * @returns {ElementList}
		 */
		all: function(selector, context) {
			if (typeof selector === 'string') {
				return new ElementList(selector ? Array.prototype.slice.call((context || document).querySelectorAll(selector)) : []);
			}
			if (selector && selector.nodeType) {
				return new ElementList([selector]);
			}
			if (selector && selector.length !== undefined) {
				return new ElementList(Array.prototype.slice.call(selector));
			}
			return new ElementList([]);
		},

		wrap: function(element) {
			return new ElementWrapper(element);
		},

		div: function() {
			return D.create('div');
		},

		span: function() {
			return D.create('span');
		},

		button: function() {
			return D.create('button').attr('type', 'button');
		}
	};

	// =========================================================================
	// Icons
	// =========================================================================

	// Drawn inline, 16 by 16, in the text colour: no icon font is loaded
	var ICON_PATHS = {
		plus: 'M8 3v10M3 8h10',
		minus: 'M3 8h10',
		times: 'M4 4l8 8M12 4l-8 8',
		check: 'M3 8.5l3.2 3.2L13 5',
		search: 'M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM14 14l-3.4-3.4',
		columns: 'M2 3h12v10H2zM6 3v10M10 3v10',
		filter: 'M2 3h12l-4.5 5.5V13l-3-1.5V8.5z',
		cog: 'M8 10.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4',
		save: 'M3 2h8l2 2v10H3zM5 2v4h5V2M5 14V9h6v5',
		pointer: 'M4 2l8 6-3.5.8 2 4-1.6.8-2-4L4 12z',
		upload: 'M8 11V3M4.5 6.5L8 3l3.5 3.5M3 13h10',
		download: 'M8 3v8M4.5 7.5L8 11l3.5-3.5M3 13h10',
		file: 'M4 2h5l3 3v9H4zM9 2v3h3',
		sheet: 'M4 2h5l3 3v9H4zM9 2v3h3M6 8h4M6 10.5h4',
		chevronDown: 'M4 6l4 4 4-4',
		chevronRight: 'M6 4l4 4-4 4',
		ellipsis: 'M3.5 8h.01M8 8h.01M12.5 8h.01',
		copy: 'M6 6h7v8H6zM3 10V2h7',
		eye: 'M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
		eyeOff: 'M2 2l12 12M6.2 4A6.6 6.6 0 0 1 8 3.5c4 0 6.5 4.5 6.5 4.5a11 11 0 0 1-2 2.5M9.9 11.9A6 6 0 0 1 8 12.5C4 12.5 1.5 8 1.5 8a11 11 0 0 1 2.6-3',
		trash: 'M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.7 9h5.6l.7-9',
		edit: 'M3 13l.6-2.6L10.8 3.2l2 2L5.6 12.4zM9.6 4.4l2 2',
		sortUp: 'M8 3v10M4.5 6.5L8 3l3.5 3.5',
		sortDown: 'M8 13V3M4.5 9.5L8 13l3.5-3.5',
		refresh: 'M13 8a5 5 0 1 1-1.5-3.5M13 2.5v3h-3',
		link: 'M6.5 9.5l3-3M7 4.5l1.2-1.2a2.5 2.5 0 0 1 3.5 3.5L10.5 8M9 11.5l-1.2 1.2a2.5 2.5 0 0 1-3.5-3.5L5.5 8',
		info: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 7.5v3.5M8 5h.01',
		warning: 'M8 2.5l6 11H2zM8 6.5v3.5M8 12h.01',
		arrowUp: 'M8 13V3M4 7l4-4 4 4',
		arrowDown: 'M8 3v10M4 9l4 4 4-4',
		arrowRight: 'M3 8h10M9 4l4 4-4 4',
		circle: 'M8 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
		star: 'M8 2l1.8 3.8 4.2.6-3 2.9.7 4.2L8 11.5l-3.7 2 .7-4.2-3-2.9 4.2-.6z',
		print: 'M4 6V2h8v4M4 12H2.5V6.5h11V12H12M4 9.5h8V14H4z'
	};

	/**
	 * The markup of an icon, hidden from screen readers
	 * @param {string} name - A key of ICON_PATHS
	 * @param {string} [className] - Extra class names
	 * @returns {string}
	 */
	function iconHtml(name, className) {
		var path = ICON_PATHS[name] || ICON_PATHS.file;
		return '<svg class="tabla-icon tabla-icon-' + name + (className ? ' ' + className : '') + '" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="' + path + '"/></svg>';
	}

	/**
	 * An icon as a wrapped element
	 * @param {string} name
	 * @param {string} [className]
	 * @returns {ElementWrapper}
	 */
	function iconEl(name, className) {
		return D.create(iconHtml(name, className));
	}

	/**
	 * An icon a page named in an option: a key of ICON_PATHS is drawn inline, anything
	 * else is taken as the class names of the page's own icon font
	 * @param {string} name
	 * @param {string} [className]
	 * @returns {ElementWrapper}
	 */
	function iconFrom(name, className) {
		if (own(ICON_PATHS, name)) {
			return iconEl(name, className);
		}
		return D.create('i')
			.attr('class', String(name) + (className ? ' ' + className : ''))
			.attr('aria-hidden', 'true');
	}

	// =========================================================================
	// Events
	// =========================================================================

	// Table-wide events, by name: Tabla.on('tabla:draw', function(detail) { ... }).
	// Each table also fires bubbling DOM events on its wrapper ('tabla.draw').

	var busListeners = Object.create(null);

	var Bus = {
		/**
		 * @param {string} event
		 * @param {Function} handler
		 * @returns {Function} Call it to stop listening
		 */
		on: function(event, handler) {
			if (typeof handler !== 'function') {
				return function() {};
			}
			(busListeners[event] = busListeners[event] || []).push({ handler: handler, once: false });
			return function() { Bus.off(event, handler); };
		},

		once: function(event, handler) {
			if (typeof handler !== 'function') {
				return function() {};
			}
			(busListeners[event] = busListeners[event] || []).push({ handler: handler, once: true });
			return function() { Bus.off(event, handler); };
		},

		off: function(event, handler) {
			var list = busListeners[event];
			if (!list) { return; }
			if (!handler) {
				delete busListeners[event];
				return;
			}
			busListeners[event] = list.filter(function(entry) { return entry.handler !== handler; });
		},

		emit: function(event, data) {
			var list = busListeners[event];
			if (!list) { return; }
			list.slice().forEach(function(entry) {
				if (entry.once) { Bus.off(event, entry.handler); }
				try {
					entry.handler(data);
				} catch (e) {
					logError('[Tabla] listener error for ' + event + ':', e);
				}
			});
		}
	};

	// =========================================================================
	// Instances
	// =========================================================================

	function InstanceRegistry(name) {
		this._name = name;
		this._instances = {};
	}

	InstanceRegistry.prototype = {
		register: function(id, instance) {
			if (!id || typeof id !== 'string' || !instance) {
				logError('[Tabla] ' + this._name + ': an instance needs an id');
				return false;
			}
			this._instances[id] = instance;
			return true;
		},

		unregister: function(id) {
			if (!own(this._instances, id)) { return false; }
			delete this._instances[id];
			return true;
		},

		get: function(id) {
			return own(this._instances, id) ? this._instances[id] : null;
		},

		has: function(id) {
			return own(this._instances, id);
		},

		getByElement: function(element) {
			if (!element) { return null; }
			var raw = element.el ? element.el : element;
			for (var id in this._instances) {
				if (!own(this._instances, id)) { continue; }
				var instance = this._instances[id];
				var container = instance.container || instance.el || instance.element;
				if (container && container.el) { container = container.el; }
				if (container === raw) { return instance; }
			}
			return null;
		},

		getAll: function() {
			var self = this;
			return Object.keys(this._instances).map(function(id) { return self._instances[id]; });
		},

		count: function() {
			return Object.keys(this._instances).length;
		},

		forEach: function(fn) {
			var self = this;
			Object.keys(this._instances).forEach(function(id) { fn(self._instances[id], id); });
		},

		destroyAll: function() {
			var self = this;
			Object.keys(this._instances).forEach(function(id) {
				var instance = self._instances[id];
				if (instance && typeof instance.destroy === 'function') {
					try {
						instance.destroy();
					} catch (e) {
						logError('[Tabla] ' + self._name + ': error destroying ' + id + ':', e);
					}
				}
				delete self._instances[id];
			});
		},

		list: function() {
			return Object.keys(this._instances);
		},

		getMap: function() {
			var map = new Map();
			this.forEach(function(instance, id) { map.set(id, instance); });
			return map;
		}
	};

	function createInstanceRegistry(name) {
		return new InstanceRegistry(name);
	}

	// =========================================================================
	// Announcements
	// =========================================================================

	// Two live regions, made on first use, that a screen reader speaks from

	var Announce = {
		politeRegion: null,
		assertiveRegion: null,
		_pending: [],

		_region: function(politeness) {
			var key = politeness + 'Region';
			if (!this[key] || !this[key].isConnected) {
				var region = document.createElement('div');
				region.className = 'tabla-sr-only';
				region.setAttribute('aria-live', politeness);
				region.setAttribute('aria-atomic', 'true');
				region.setAttribute('role', politeness === 'assertive' ? 'alert' : 'status');
				region.setAttribute('data-tabla-announcer', politeness);
				document.body.appendChild(region);
				this[key] = region;
			}
			return this[key];
		},

		_say: function(politeness, message) {
			if (!message || !document.body) { return; }
			var self = this;
			var region = this._region(politeness);
			this._pending.forEach(function(id) { clearTimeout(id); });
			this._pending = [];
			region.textContent = '';
			// a region that goes from empty to text is the change a screen reader notices
			var timer = setTimeout(function() {
				region.textContent = message;
				var at = self._pending.indexOf(timer);
				if (at !== -1) { self._pending.splice(at, 1); }
			}, 50);
			this._pending.push(timer);
		},

		polite: function(message) {
			this._say('polite', message);
		},

		assertive: function(message) {
			this._say('assertive', message);
		},

		clear: function() {
			this._pending.forEach(function(id) { clearTimeout(id); });
			this._pending = [];
			if (this.politeRegion) { this.politeRegion.textContent = ''; }
			if (this.assertiveRegion) { this.assertiveRegion.textContent = ''; }
		}
	};

	// =========================================================================
	// Adapters
	// =========================================================================

	// A page that has its own widgets hands them over here and tables use them:
	//     Tabla.use('modal', { prompt: function(options) { ... } });
	// A slot left null runs the plain behaviour built into this file.

	var adapters = {
		comboBox: null,                      // { init(select, options), getInstance(select) }
		contextMenu: null,                   // { show(x, y, options), hide() } (set below)
		datePicker: null,                    // { create(element, options) }
		advancedFilter: null,                // { init(button, options) }
		modal: null,                         // { prompt(options) }
		toast: null,                         // { logError(message), success(message), info(message) }
		keyboard: null,                      // { register(binding) } returning an unregister function
		focusManager: null,                  // { registerRegion(region) }
		actionRegistry: null,                // { getActions(name, context) }
		emptyState: null,                    // { html(options) }
		api: null,                           // { get(url, params, options) } returning a promise of JSON
		socket: null                         // { subscribe, on, off, isConnected, isInitialized, init, connect }
	};

	/**
	 * Hand a table an adapter, or take one back with null
	 * @param {string} name - A key of the adapters above
	 * @param {Object|null} implementation
	 * @returns {Object|null} What was set
	 */
	function useAdapter(name, implementation) {
		if (!own(adapters, name)) {
			logWarn('[Tabla] use(): no adapter is called ' + name + '. The names are ' + Object.keys(adapters).join(', '));
			return null;
		}
		if (arguments.length > 1) {
			adapters[name] = implementation || (name === 'contextMenu' ? ContextMenu : null);
		}
		return adapters[name];
	}

	// =========================================================================
	// Pagination
	// =========================================================================

	var Pager = (function() {

		// DEFAULTS
		// =========================================================================

		var DEFAULTS = {
			// Position
			mode: 'offset',             // 'offset' (page numbers) | 'cursor' (keyset)
			page: 1,                    // Starting page (offset mode)
			cursor: null,               // Starting cursor (cursor mode)

			// Size
			pageSize: 20,
			pageSizes: null,            // e.g. [10, 25, 50, 100]; -1 in the list means "all"
			maxPageSize: 500,           // Clamp for setPageSize()/a configured pageSize
			pageSizeResets: 'keep',     // 'keep' (stay on the same first item) | 'first' (go to page 1)

			// Totals (offset mode). null = unknown; hasNext/hasMore is then inferred from results.
			total: null,

			// Data loading. `load` wins over `url` when both are given.
			load: null,                 // function(req) -> Promise<result|Array>
			url: null,                  // string, or function(req) -> string: GET through the api adapter when one is set, else fetch
			params: null,               // query names, merged over PARAM_NAMES; a falsy name leaves that param out
			extraParams: null,          // object, or function(req) -> object: filters, sort... (null/undefined values dropped)
			responseMap: null,          // dotted paths, merged over RESPONSE_MAP (with fallbacks, see _parseResponse)
			parseResponse: null,        // function(data, req) -> result: replaces responseMap entirely
			requestOptions: null,       // passed to the api adapter (headers, timeout...) or, as headers, to fetch
			api: true,                  // false: plain fetch even when an api adapter is set (a cross-origin
			                            // endpoint, say)

			// Infinite scroll: true, or { sentinel, root, rootMargin, maxAutoLoads } (INFINITE_DEFAULTS)
			infinite: false,

			// Controls, drawn into the container (nothing is drawn without one)
			controls: null,             // 'pages' | 'simple' | 'loadmore' | 'none'; null: 'loadmore' with
			                            // infinite, 'simple' in cursor mode, else 'pages'
			maxButtons: 7,              // page-number buttons, ellipses and first/last page included (min 5)
			showFirstLast: false,       // « » buttons ('pages' only)
			showInfo: true,             // "Showing 21–40 of 120"
			hideSinglePage: true,       // no prev/next/numbers when everything fits on one page
			labels: null,               // { name: 'text with {placeholders}' | function(params) } - see TEXT
			announce: null,             // screen-reader announcements; null: on when controls are drawn
			density: 'default',         // 'compact' | 'default' | 'comfortable'
			className: null,            // extra class(es) on the controls' root

			// Callbacks
			onChange: null,             // function(state, meta)
			onLoad: null,                // function(result, state, meta) - meta.req: what was loaded (append, page...)
			onError: null,               // function(error, state)
			onEnd: null,                 // function(state) - a loadMore() result left nothing after it

			disabled: false
		};

		// Query parameter names the `url` adapter sends. Offset mode: page (and offset, when named)
		// plus pageSize. Cursor mode: cursor (left out on the first page, where it's null) plus pageSize.
		var PARAM_NAMES = {
			page: 'page',
			pageSize: 'limit',
			offset: null,
			cursor: 'cursor'
		};

		// Where the `url` adapter looks in a response first; _parseResponse falls back to common
		// alternatives. There is deliberately no `page`: the page is what was asked for.
		var RESPONSE_MAP = {
			items: 'data',
			total: 'total',
			hasMore: 'hasMore',
			nextCursor: 'nextCursor',
			prevCursor: 'prevCursor'
		};

		// Every string the controls show or announce, looked up when it's drawn (so a language
		// change applies at the next render). options.labels[name] replaces one: a string, with
		// the same {placeholders}, or a function(params) returning the text.
		var TEXT = {
			label: function(p) { return translate('pagination.label', 'Pagination', p); },
			first: function(p) { return translate('pagination.first', 'First page', p); },
			previous: function(p) { return translate('pagination.previous', 'Previous page', p); },
			next: function(p) { return translate('pagination.next', 'Next page', p); },
			last: function(p) { return translate('pagination.last', 'Last page', p); },
			page: function(p) { return translate('pagination.page', 'Page {page}', p); },
			pageOf: function(p) { return translate('pagination.pageOf', 'Page {page} of {total}', p); },
			loadMore: function(p) { return translate('pagination.loadMore', 'Load more', p); },
			tryAgain: function(p) { return translate('pagination.tryAgain', 'Try again', p); },
			loading: function(p) { return translate('common.loading', 'Loading...', p); },
			allLoaded: function(p) { return translate('pagination.allLoaded', 'All items loaded', p); },
			pageSize: function(p) { return translate('pagination.pageSize', 'Items per page', p); },
			all: function(p) { return translate('pagination.all', 'All', p); },
			showing: function(p) { return translate('pagination.showing', 'Showing {start}–{end} of {total}', p); },
			showingNoTotal: function(p) { return translate('pagination.showingNoTotal', 'Showing {start}–{end}', p); },
			loadedMore: function(p) { return translate('pagination.loadedMore', { one: '{count} more item loaded', other: '{count} more items loaded' }, p); },
			loadError: function(p) { return translate('pagination.loadError', 'Could not load more items.', p); },
			pageError: function(p) { return translate('pagination.pageError', 'Could not load this page.', p); }
		};

		var CONTROLS = ['pages', 'simple', 'loadmore', 'none'];

		var INFINITE_DEFAULTS = {
			sentinel: null,             // element/selector to watch; default: one appended to the container
			root: null,                 // scrolling ancestor (element/selector); null = the viewport
			rootMargin: '200px',        // start loading this far before the sentinel is reached
			maxAutoLoads: null          // pause after this many automatic loads in a row (a manual loadMore() resumes)
		};

		// =========================================================================
		// Pure helpers (position maths - offset mode)
		// =========================================================================

		function clampInt(n, min, max, fallback) {
			n = parseInt(n, 10);
			if (isNaN(n)) { n = fallback; }
			if (min != null && n < min) { n = min; }
			if (max != null && n > max) { n = max; }
			return n;
		}

		function isAllPageSize(pageSize) {
			return pageSize === -1 || pageSize === Infinity;
		}

		function computeTotalPages(total, pageSize) {
			if (total == null) { return null; }
			if (isAllPageSize(pageSize) || !pageSize || pageSize <= 0) { return 1; }
			return Math.max(1, Math.ceil(total / pageSize));
		}

		function computeWindow(page, pageSize, total) {
			if (isAllPageSize(pageSize)) {
				return { offset: 0, start: total ? 1 : 0, end: total || 0 };
			}
			var offset = (page - 1) * pageSize;
			var start = (total === 0) ? 0 : offset + 1;
			var end = (total != null) ? Math.min(offset + pageSize, total) : (offset + pageSize);
			if (total === 0) { end = 0; }
			return { offset: offset, start: start, end: end };
		}

		/**
		 * The page numbers to draw, with 'gap' for an ellipsis, never more than `max` entries and
		 * always the same count once there are more pages than that (so the controls don't change
		 * width as the current page moves): first and last page, and `current` with its neighbours.
		 * An ellipsis never hides just one page - that page is shown instead.
		 *     pageWindow(1, 20, 7)  -> [1, 2, 3, 4, 5, 'gap', 20]
		 *     pageWindow(10, 20, 7) -> [1, 'gap', 9, 10, 11, 'gap', 20]
		 *     pageWindow(18, 20, 7) -> [1, 'gap', 16, 17, 18, 19, 20]
		 */
		function pageWindow(current, total, max) {
			var pages = [];
			var i;
			max = Math.max(5, parseInt(max, 10) || 7);
			if (total <= max) {
				for (i = 1; i <= total; i++) { pages.push(i); }
				return pages;
			}
			var side = Math.floor((max - 5) / 2);
			if (current - side <= 3) {
				for (i = 1; i <= max - 2; i++) { pages.push(i); }
				pages.push('gap', total);
			} else if (current + side >= total - 2) {
				pages.push(1, 'gap');
				for (i = total - (max - 3); i <= total; i++) { pages.push(i); }
			} else {
				pages.push(1, 'gap');
				for (i = current - side; i <= current + side; i++) { pages.push(i); }
				pages.push('gap', total);
			}
			return pages;
		}

		function fillText(text, params) {
			return String(text).replace(/\{(\w+)\}/g, function(whole, name) {
				return params && params[name] !== undefined && params[name] !== null ? String(params[name]) : whole;
			});
		}

		// =========================================================================
		// Pure helpers (loading)
		// =========================================================================

		// A cancellation, not a failure: the request was aborted on purpose (superseded, reset,
		// destroyed, a page change). A *timeout* is marked timedOut too, and that is a failure.
		function isCancellation(err) {
			return !!err && err.name === 'AbortError' && !err.timedOut;
		}

		// { found, value } for a dotted path, so `next_cursor: null` (the end) is told apart from
		// a response that has no such field at all.
		function getPath(obj, path) {
			if (!path || obj == null) { return { found: false }; }
			var parts = String(path).split('.');
			var cur = obj;
			for (var i = 0; i < parts.length; i++) {
				if (cur == null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, parts[i])) {
					return { found: false };
				}
				cur = cur[parts[i]];
			}
			return { found: true, value: cur };
		}

		function firstFound(obj, paths, test) {
			for (var i = 0; i < paths.length; i++) {
				var r = getPath(obj, paths[i]);
				if (r.found && (!test || test(r.value))) { return r; }
			}
			return { found: false };
		}

		function copyDefined(from, to) {
			if (!from) { return to; }
			Object.keys(from).forEach(function(key) {
				if (from[key] !== null && from[key] !== undefined) { to[key] = from[key]; }
			});
			return to;
		}

		// CSS margin shorthand in px ('200px', '100px 0px', ...) -> [top, right, bottom, left].
		// Anything not in px counts as 0 (only used for the post-load re-check, see _sentinelInView).
		function parseMargin(margin) {
			var parts = String(margin || '0px').trim().split(/\s+/).map(function(p) {
				var n = /^(-?\d+(?:\.\d+)?)px$/.exec(p);
				return n ? parseFloat(n[1]) : 0;
			});
			var t = parts[0] || 0;
			var r = parts.length > 1 ? parts[1] : t;
			var b = parts.length > 2 ? parts[2] : t;
			var l = parts.length > 3 ? parts[3] : r;
			return [t, r, b, l];
		}

		function resolveElement(target) {
			if (!target) { return null; }
			if (typeof target === 'string') { return document.querySelector(target); }
			if (target.nodeType) { return target; }
			if (target.el && target.el.nodeType) { return target.el; }
			return null;
		}

		// =========================================================================
		// PaginationInstance
		// =========================================================================

		var instanceCounter = 0;

		function resolveContainer(container) {
			if (!container) { return null; }
			if (typeof container === 'string') {
				var wrapped = D.one(container);
				return wrapped && wrapped.el ? wrapped : null;
			}
			if (container.nodeType) { return D.wrap(container); }
			if (container.el !== undefined) { return container.el ? container : null; }
			return null;
		}

		/**
		 * @constructor
		 * @param {string|Element|null} container - Optional host element (the controls are drawn into it)
		 * @param {Object} [options]
		 */
		function PaginationInstance(container, options) {
			options = options || {};

			this.id = options.id || ('pagination-' + (++instanceCounter));
			this.options = this._mergeOptions(options);
			this.container = resolveContainer(container);

			if (container && !this.container) {
				logWarn('[Tabla.Pagination] Container not found, running headless:', container);
			}

			this._destroyed = false;
			this._seq = 0;
			this._controller = null;
			this._cursorStack = [];       // cursors visited before the current one (cursor mode back-stack)
			this._pendingReq = null;      // the navigation currently in flight (auto or manual)
			this._hasNextKnown = false;   // has a result ever told us whether there's more?
			this._hasNextGuess = true;    // optimistic until a result says otherwise

			this._state = this._initialState();
			this._auto = null;            // infinite-scroll state, see _setupInfinite()
			this._ui = null;              // the drawn controls, see _buildControls()
			this._warnedNoItems = false;

			PaginationInstance._registry().register(this.id, this);

			this._buildControls();

			if (this.options.infinite) {
				this._setupInfinite();
			}

			this._render();
		}

		PaginationInstance._registry = function() {
			if (!PaginationInstance.__registry) {
				PaginationInstance.__registry = createInstanceRegistry('Pagination');
			}
			return PaginationInstance.__registry;
		};

		// -------------------------------------------------------------------
		// Options
		// -------------------------------------------------------------------

		PaginationInstance.prototype._mergeOptions = function(options) {
			var merged = {};
			var key;
			for (key in DEFAULTS) {
				if (DEFAULTS.hasOwnProperty(key)) { merged[key] = DEFAULTS[key]; }
			}
			for (key in options) {
				if (options.hasOwnProperty(key)) { merged[key] = options[key]; }
			}

			if (merged.mode !== 'offset' && merged.mode !== 'cursor') {
				logWarn('[Tabla.Pagination] Unknown mode "' + merged.mode + '", using "offset"');
				merged.mode = 'offset';
			}

			merged.pageSize = this._validatePageSize(merged.pageSize, merged.maxPageSize, DEFAULTS.pageSize);

			if (merged.infinite) {
				var inf = {};
				for (key in INFINITE_DEFAULTS) {
					if (INFINITE_DEFAULTS.hasOwnProperty(key)) { inf[key] = INFINITE_DEFAULTS[key]; }
				}
				if (typeof merged.infinite === 'object') {
					for (key in merged.infinite) {
						if (merged.infinite.hasOwnProperty(key)) { inf[key] = merged.infinite[key]; }
					}
				}
				merged.infinite = inf;
			} else {
				merged.infinite = null;
			}

			return merged;
		};

		PaginationInstance.prototype._validatePageSize = function(pageSize, maxPageSize, fallback) {
			if (pageSize === 'all' || isAllPageSize(pageSize) || parseInt(pageSize, 10) === -1) { return -1; }
			var n = parseInt(pageSize, 10);
			if (isNaN(n) || n <= 0) {
				logWarn('[Tabla.Pagination] Invalid pageSize "' + pageSize + '", using ' + fallback);
				return fallback;
			}
			if (maxPageSize && maxPageSize > 0 && n > maxPageSize) {
				return maxPageSize;
			}
			return n;
		};

		// -------------------------------------------------------------------
		// State
		// -------------------------------------------------------------------

		PaginationInstance.prototype._initialState = function() {
			var o = this.options;
			var page = o.mode === 'offset' ? clampInt(o.page, 1, null, 1) : 1;
			var win = computeWindow(page, o.pageSize, o.total);

			return {
				mode: o.mode,
				page: page,
				pageSize: o.pageSize,
				total: o.total,
				totalPages: computeTotalPages(o.total, o.pageSize),
				offset: win.offset,
				start: win.start,
				end: win.end,
				cursor: o.mode === 'cursor' ? (o.cursor || null) : null,
				nextCursor: null,
				prevCursor: null,
				loaded: 0,
				loading: false,
				error: null
			};
		};

		/**
		 * @returns {Object} A copy of the current state
		 */
		PaginationInstance.prototype.getState = function() {
			var s = {};
			for (var k in this._state) {
				if (this._state.hasOwnProperty(k)) { s[k] = this._state[k]; }
			}
			s.hasNext = this._computeHasNext();
			s.hasPrev = this._computeHasPrev();
			s.disabled = !!this.options.disabled;
			// null unless `infinite` is on. paused: the sentinel no longer loads on its own - reason
			// 'max' (maxAutoLoads reached), 'error' (the last load failed), 'unsupported' (no
			// IntersectionObserver) or 'no-sentinel'. A manual loadMore() resumes 'max'/'error';
			// the controls show a "Load more" button whenever it's paused.
			s.infinite = this._auto ? {
				paused: this._auto.paused,
				reason: this._auto.reason,
				autoLoads: this._auto.count
			} : null;
			return s;
		};

		/**
		 * Restore a previously captured state (for example from history or a URL) without
		 * triggering a load, unless `{ load: true }` is passed.
		 * @param {Object} state
		 * @param {Object} [opts]
		 * @returns {Promise}
		 */
		PaginationInstance.prototype.setState = function(state, opts) {
			opts = opts || {};
			state = state || {};
			var s = this._state;

			if (state.mode === 'offset' || state.mode === 'cursor') { s.mode = this.options.mode = state.mode; }
			if (state.pageSize != null) { s.pageSize = this.options.pageSize = this._validatePageSize(state.pageSize, this.options.maxPageSize, s.pageSize); }
			if (state.total !== undefined) { s.total = state.total; }
			if (state.page != null) { s.page = clampInt(state.page, 1, null, 1); }
			if (state.cursor !== undefined) { s.cursor = state.cursor; }
			if (state.nextCursor !== undefined) {
				// as setCursors(): a restored next cursor is where next() goes, not the current page again
				s.nextCursor = state.nextCursor;
				this._hasNextKnown = true;
			}
			if (state.prevCursor !== undefined) { s.prevCursor = state.prevCursor; }
			if (state.loaded != null) { s.loaded = state.loaded; }

			this._recomputeWindow();
			this._cursorStack = Array.isArray(state.cursorStack) ? state.cursorStack.slice() : [];

			if (opts.load) {
				return this.reload();
			}

			this._emitChange(null);
			return Promise.resolve(this.getState());
		};

		PaginationInstance.prototype._recomputeWindow = function() {
			var s = this._state;
			s.totalPages = computeTotalPages(s.total, s.pageSize);
			var win = computeWindow(s.page, s.pageSize, s.total);
			s.offset = win.offset;
			s.start = win.start;
			s.end = win.end;
		};

		PaginationInstance.prototype._computeHasNext = function() {
			var s = this._state;
			if (s.mode === 'offset') {
				if (s.totalPages != null) { return s.page < s.totalPages; }
				return this._hasNextGuess;
			}
			// cursor mode
			if (this._hasNextKnown) { return s.nextCursor != null; }
			return this._hasNextGuess;
		};

		PaginationInstance.prototype._computeHasPrev = function() {
			var s = this._state;
			if (s.mode === 'offset') { return s.page > 1; }
			return this._cursorStack.length > 0;
		};

		PaginationInstance.prototype.hasNext = function() { return this._computeHasNext(); };
		PaginationInstance.prototype.hasPrev = function() { return this._computeHasPrev(); };
		PaginationInstance.prototype.isLoading = function() { return !!this._state.loading; };

		/**
		 * @param {Array} items
		 * @returns {Array} The slice of `items` belonging to the current page (offset mode,
		 *          client-side data). In load-more/cursor use, every item given is returned.
		 */
		PaginationInstance.prototype.slice = function(items) {
			items = items || [];
			var s = this._state;
			if (s.mode !== 'offset' || isAllPageSize(s.pageSize)) { return items.slice(); }
			return items.slice(s.offset, s.offset + s.pageSize);
		};

		// -------------------------------------------------------------------
		// Stale-safe request guard (for hosts that run their own fetch)
		// -------------------------------------------------------------------

		/**
		 * Start a request. Aborts whatever this instance previously started, so only the
		 * latest call's `isCurrent()` ever returns true. A host (or this module's own auto-load
		 * path) checks `isCurrent()` before acting on a response, so a late or duplicate one
		 * is never applied.
		 * @returns {{ signal: AbortSignal, isCurrent: function(): boolean }}
		 */
		PaginationInstance.prototype.guard = function() {
			if (this._controller) {
				try { this._controller.abort(); } catch (e) { /* already aborted */ }
			}
			var controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
			this._controller = controller;
			var seq = ++this._seq;
			var self = this;
			return {
				signal: controller ? controller.signal : null,
				isCurrent: function() { return !self._destroyed && self._seq === seq; }
			};
		};

		// -------------------------------------------------------------------
		// Manual integration: host drives its own fetch, reports back here
		// -------------------------------------------------------------------

		PaginationInstance.prototype.setLoading = function(loading) {
			this._state.loading = !!loading;
			if (!loading) { this._state.error = null; }
			this._emitChange(this._pendingReq);
			return this;
		};

		PaginationInstance.prototype.setError = function(error) {
			this._state.loading = false;
			this._state.error = error || null;
			var req = this._pendingReq;
			this._pendingReq = null;
			// what retry() tries again: in cursor mode a failed move never moved (see _move), so
			// reloading the current page would not be it
			this._failedReq = error && req ? req : null;
			if (error) {
				// an automatic load that just failed must not be retried by the sentinel in a loop
				if (this._auto) { this._pauseAuto('error'); }
				this._say(this._text(req && req.append ? 'loadError' : 'pageError'), true);
				this._callback('onError', error, this.getState());
				this._emit('error', { error: error, req: this._describeChangeReq(req) });
			}
			this._emitChange(null);
			return this;
		};

		// A host callback that throws is reported, and never leaves this instance half-updated.
		PaginationInstance.prototype._callback = function(name) {
			var fn = this.options[name];
			if (typeof fn !== 'function') { return; }
			try {
				fn.apply(null, Array.prototype.slice.call(arguments, 1));
			} catch (e) {
				logError('[Tabla.Pagination] ' + name + ' callback error:', e);
			}
		};

		/**
		 * Apply the result of a load the host performed itself (or Pagination's own auto-load).
		 * Commits the pending navigation (position, totals, cursors, loaded count) and clears the
		 * loading/error state.
		 * @param {Array|{items:Array, total?:number, hasMore?:boolean, nextCursor?:*, prevCursor?:*, loaded?:number}} result
		 * @returns {Object} the new state
		 */
		PaginationInstance.prototype.setResult = function(result) {
			var req = this._pendingReq || this._implicitReq();
			var loadedBefore = this._state.loaded || 0;
			this._pendingReq = null;
			this._failedReq = null;
			this._commit(req, this._normalizeResult(result));
			this._state.loading = false;
			this._state.error = null;

			this._callback('onLoad', result, this.getState(), { req: this._describeChangeReq(req) });
			this._emit('load', { result: result, req: this._describeChangeReq(req) });
			this._emitChange(req);
			this._announceResult(req, loadedBefore);

			// the end: a load-more whose result says there is nothing after it
			if (req.append && !this._computeHasNext()) {
				this._callback('onEnd', this.getState());
				this._emit('end', { state: this.getState() });
			}

			// a page that didn't fill the viewport leaves the sentinel in view, and an
			// IntersectionObserver only reports *changes* - so look again once the host has drawn
			if (this._auto) { this._scheduleRecheck(); }
			return this.getState();
		};

		/** Convenience: report a known total (offset mode) without moving position. */
		PaginationInstance.prototype.setTotal = function(total) {
			if (this._state.mode !== 'offset') {
				logWarn('[Tabla.Pagination] setTotal() has no effect in cursor mode');
				return this.getState();
			}
			this._state.total = total;
			this._recomputeWindow();
			this._emitChange(null);
			return this.getState();
		};

		/**
		 * Convenience: report whether there's more (a host that knows no total and no cursor, only
		 * "that was the last of it"), without moving position.
		 * @param {boolean} more
		 */
		PaginationInstance.prototype.setHasMore = function(more) {
			this._hasNextKnown = true;
			this._hasNextGuess = !!more;
			if (this._state.mode === 'cursor' && !more) { this._state.nextCursor = null; }
			if (this._state.mode === 'cursor' && more && this._state.nextCursor == null) {
				// more, but no cursor to continue from: the next forward load starts from the current one
				this._hasNextKnown = false;
			}
			this._emitChange(null);
			return this.getState();
		};

		/** Convenience: report cursors (cursor mode) without moving position. */
		PaginationInstance.prototype.setCursors = function(cursors) {
			cursors = cursors || {};
			if (cursors.next !== undefined) {
				this._state.nextCursor = cursors.next;
				this._hasNextKnown = true;
			}
			if (cursors.prev !== undefined) { this._state.prevCursor = cursors.prev; }
			this._emitChange(null);
			return this.getState();
		};

		// A manual setResult() with no preceding next()/prev()/... call (the host is just
		// reporting the first load) is treated as "first()".
		PaginationInstance.prototype._implicitReq = function() {
			return { direction: 'first', append: false, page: 1, cursor: null, implicit: true };
		};

		PaginationInstance.prototype._normalizeResult = function(result) {
			if (Array.isArray(result)) { return { items: result }; }
			return result || {};
		};

		// -------------------------------------------------------------------
		// Navigation
		// -------------------------------------------------------------------

		PaginationInstance.prototype._move = function(req) {
			if (this.options.disabled || this._destroyed) { return Promise.resolve(this.getState()); }
			if (this._state.loading) { return Promise.resolve(this.getState()); }
			// a new move: whatever failed before is no longer what Try again means
			this._failedReq = null;

			this._pendingReq = req;

			// Load-more never moves ahead of its result (see _commit). Cursor mode can't either:
			// the cursor that identifies "the next page" *is* the fetch's own result, so there is
			// nothing to move to optimistically until a response comes back.
			var commitOnSuccess = req.append || this._state.mode === 'cursor';

			if (commitOnSuccess) {
				this._state.loading = true;
				this._state.error = null;
				this._emitChange(req, true);
			} else {
				// Offset replace-navigation is optimistic: the target page is already known, so
				// the position moves now and its content loads into that frame (and can be
				// retried on that same target on failure).
				this._applyPosition(req);
				this._state.loading = this._hasLoader();
				this._state.error = null;
				this._emitChange(req, true);
			}

			if (this._hasLoader()) {
				return this._autoLoad(req);
			}

			// No loader configured: headless/manual use. The host reacts to the 'change' event
			// (reading meta.req off it while state.loading is true) and calls
			// setResult()/setError() itself once its own fetch settles. An offset move is already
			// complete (the host has the data, or will fetch into the new frame): say so now.
			if (!commitOnSuccess) {
				this._state.loading = false;
				this._announceResult(req, this._state.loaded);
				req.announced = true;
			}
			return Promise.resolve(this.getState());
		};

		PaginationInstance.prototype._hasLoader = function() {
			return typeof this.options.load === 'function' || !!this.options.url;
		};

		// The automatic path: `load(req)` or the `url` adapter, behind a guard() token so only the
		// latest request can ever land.
		PaginationInstance.prototype._autoLoad = function(req) {
			var self = this;
			var token = this.guard();
			var described = this._describeRequest(req, token.signal);
			var result;
			try {
				result = typeof this.options.load === 'function' ? this.options.load(described) : this._urlLoad(described);
			} catch (e) {
				return Promise.resolve(this._loadFailed(e));
			}
			if (!result || typeof result.then !== 'function') { result = Promise.resolve(result); }

			return result.then(function(value) {
				if (!token.isCurrent()) { return self.getState(); }
				return self.setResult(value);
			}, function(err) {
				// superseded or destroyed: whatever replaced this request owns the state now
				if (!token.isCurrent()) { return self.getState(); }
				// still current but cancelled (the page moved on, say): not a
				// failure, but the busy state has to end or every later navigation stays blocked
				if (isCancellation(err)) { return self._loadCancelled(); }
				return self._loadFailed(err);
			});
		};

		PaginationInstance.prototype._loadFailed = function(err) {
			logError('[Tabla.Pagination] Load failed:', err);
			this.setError(err);
			return this.getState();
		};

		PaginationInstance.prototype._loadCancelled = function() {
			this._state.loading = false;
			this._pendingReq = null;
			this._emitChange(null);
			return this.getState();
		};

		// -------------------------------------------------------------------
		// The `url` adapter
		// -------------------------------------------------------------------

		/**
		 * GET `url` with this request's query, through the api adapter when one is set,
		 * or fetch otherwise, and parse the response.
		 * Either way the request carries `req.signal`, so guard()/reset()/destroy() cancel it.
		 */
		PaginationInstance.prototype._urlLoad = function(req) {
			var self = this;
			var o = this.options;
			var url = typeof o.url === 'function' ? o.url(req) : o.url;
			var query = this._buildQuery(req);
			var requestOptions = o.requestOptions || {};
			var parse = function(data) { return self._parseResponse(data, req); };

			if (o.api !== false && adapters.api && typeof adapters.api.get === 'function') {
				return adapters.api.get(url, query, Object.assign({}, requestOptions, { signal: req.signal })).then(parse);
			}

			var qs = new URLSearchParams(query).toString();
			if (qs) { url += (url.indexOf('?') === -1 ? '?' : '&') + qs; }

			// requestOptions.timeout (ms): the request is dropped then, and fails as timedOut
			var limit = Number(requestOptions.timeout) > 0 ? Number(requestOptions.timeout) : 0;
			var signal = req.signal || null;
			var timer = null;
			var timedOut = false;
			if (limit && typeof AbortController === 'function') {
				var controller = new AbortController();
				if (req.signal) {
					if (req.signal.aborted) {
						controller.abort();
					} else {
						req.signal.addEventListener('abort', function() { controller.abort(); });
					}
				}
				timer = setTimeout(function() {
					timedOut = true;
					controller.abort();
				}, limit);
				signal = controller.signal;
			}

			return fetch(url, {
				method: 'GET',
				credentials: 'same-origin',
				headers: Object.assign({ 'Accept': 'application/json' }, requestOptions.headers || {}),
				signal: signal
			}).then(function(response) {
				if (!response.ok) {
					var httpError = new Error('HTTP ' + response.status);
					httpError.status = response.status;
					throw httpError;
				}
				return response.json();
			}).then(function(data) {
				clearTimeout(timer);
				return data;
			}, function(err) {
				clearTimeout(timer);
				if (timedOut) {
					var late = new Error('No answer after ' + limit + ' ms');
					late.name = 'TimeoutError';
					late.timedOut = true;
					throw late;
				}
				throw err;
			}).then(parse);
		};

		/**
		 * The query for a request: extraParams first, then the pagination params on top (so a stale
		 * `page` in extraParams can't win). Null/undefined values are left out; so is the cursor on
		 * a first page, and the page size when it's -1 ("all").
		 */
		PaginationInstance.prototype._buildQuery = function(req) {
			var o = this.options;
			var names = Object.assign({}, PARAM_NAMES, o.params || {});
			var extra = typeof o.extraParams === 'function' ? o.extraParams(req) : o.extraParams;
			var query = copyDefined(extra, {});

			if (req.mode === 'offset') {
				if (names.page) { query[names.page] = req.page; }
				if (names.offset) { query[names.offset] = req.offset; }
			} else if (names.cursor && req.cursor !== null && req.cursor !== undefined) {
				query[names.cursor] = req.cursor;
			}
			if (names.pageSize && req.pageSize > 0) { query[names.pageSize] = req.pageSize; }
			return query;
		};

		/**
		 * A response -> the result contract ({ items, total?, hasMore?, nextCursor?, prevCursor? }).
		 * `responseMap` paths are tried first, then the usual alternatives. A present-but-null
		 * next cursor is kept (it means "the end"); an absent one is left out (hasMore, or a short
		 * page, decides instead).
		 */
		PaginationInstance.prototype._parseResponse = function(data, req) {
			var o = this.options;
			if (typeof o.parseResponse === 'function') { return o.parseResponse(data, req); }
			if (Array.isArray(data)) { return { items: data }; }

			var map = Object.assign({}, RESPONSE_MAP, o.responseMap || {});
			var isArray = function(v) { return Array.isArray(v); };
			var items = firstFound(data, [map.items, 'data', 'items', 'results', 'records'], isArray);
			var result = { items: items.found ? items.value : [] };

			if (!items.found && !this._warnedNoItems) {
				this._warnedNoItems = true;
				logWarn('[Tabla.Pagination] No items array found in the response; set responseMap.items (or parseResponse)');
			}

			// deliberately no `count`: many APIs use it for the size of *this* page
			var total = firstFound(data, [map.total, 'total', 'totalCount', 'total_count', 'recordsFiltered'], function(v) {
				return v !== null && v !== '' && !isNaN(Number(v));
			});
			if (total.found) { result.total = Number(total.value); }

			var hasMore = firstFound(data, [map.hasMore, 'hasMore', 'has_more'], function(v) { return v !== null && v !== undefined; });
			if (hasMore.found) { result.hasMore = !!hasMore.value; }

			if (req.mode === 'cursor') {
				var next = firstFound(data, [map.nextCursor, 'nextCursor', 'next_cursor']);
				if (next.found) { result.nextCursor = next.value === undefined ? null : next.value; }
				var prev = firstFound(data, [map.prevCursor, 'prevCursor', 'prev_cursor']);
				if (prev.found) { result.prevCursor = prev.value === undefined ? null : prev.value; }
			}
			return result;
		};

		PaginationInstance.prototype._describeRequest = function(req, signal) {
			var s = this._state;
			return {
				mode: s.mode,
				page: req.page != null ? req.page : s.page,
				pageSize: s.pageSize,
				offset: req.page != null ? computeWindow(req.page, s.pageSize, s.total).offset : s.offset,
				cursor: req.cursor !== undefined ? req.cursor : s.cursor,
				direction: req.direction,
				append: !!req.append,
				signal: signal
			};
		};

		// Applies an offset replace-navigation's position immediately (optimistic: the target
		// page is already known). Cursor mode and load-more are never optimistic - see _move()
		// and _commit().
		PaginationInstance.prototype._applyPosition = function(req) {
			var s = this._state;
			s.page = req.page;
			this._recomputeWindow();
		};

		// Applies a result. For an offset replace-navigation, the position was already set by
		// _applyPosition(); everything else (load-more's page/loaded count, every cursor-mode
		// move) only advances here, once the result is known.
		PaginationInstance.prototype._commit = function(req, result) {
			var s = this._state;
			var items = Array.isArray(result.items) ? result.items : null;
			var addedCount = items ? items.length : (typeof result.loaded === 'number' ? result.loaded : 0);

			// before the window is recomputed, so totalPages/end reflect the total that came with it
			if (result.total !== undefined) { s.total = result.total; }

			if (s.mode === 'offset') {
				if (req.append) {
					s.page = (req.page != null ? req.page : s.page + 1);
					s.loaded = (s.loaded || 0) + addedCount;
				} else {
					s.loaded = items ? items.length : s.loaded;
				}
				this._recomputeWindow();
			} else {
				// Cursor mode: `req.cursor` is the value that was actually sent (computed by
				// next()/prev()/first()/reload()/loadMore()); state.cursor becomes that value,
				// and the back-stack records how to get back to the page being left.
				var usedCursor = req.cursor !== undefined ? req.cursor : s.cursor;
				if (req.direction === 'prev') {
					this._cursorStack.pop();
				} else if (req.direction === 'next') {
					this._cursorStack.push(s.cursor);
				} else if (req.direction === 'first') {
					this._cursorStack = [];
				}
				s.cursor = usedCursor;
				s.loaded = req.append ? (s.loaded || 0) + addedCount : (items ? items.length : s.loaded);
				// cursor pages have no number of their own: this one is the pages behind it, plus one
				s.page = this._cursorStack.length + 1;
			}

			if (s.mode === 'offset') {
				if (result.hasMore !== undefined) {
					this._hasNextKnown = true;
					this._hasNextGuess = !!result.hasMore;
				} else if (items) {
					this._hasNextKnown = true;
					this._hasNextGuess = items.length >= s.pageSize && s.pageSize > 0;
				}
			} else {
				if (result.nextCursor !== undefined) {
					s.nextCursor = result.nextCursor;
					this._hasNextKnown = true;
				} else if (result.hasMore !== undefined) {
					this._hasNextKnown = true;
					this._hasNextGuess = !!result.hasMore;
				}
				if (result.prevCursor !== undefined) { s.prevCursor = result.prevCursor; }
			}
		};

		// The cursor value to send for a forward move (next()/loadMore()): the one the last
		// response told us to use, or - before anything has been fetched yet - the starting
		// cursor, so the very first next()/loadMore() call behaves like first().
		PaginationInstance.prototype._forwardCursor = function() {
			return this._hasNextKnown ? this._state.nextCursor : this._state.cursor;
		};

		/** @returns {Promise} */
		PaginationInstance.prototype.next = function() {
			if (!this._computeHasNext()) { return Promise.resolve(this.getState()); }
			var s = this._state;
			if (s.mode === 'offset') {
				return this._move({ direction: 'next', append: false, page: s.page + 1 });
			}
			// Before anything has ever loaded, "next" is really "the first page": there is no
			// earlier page to remember on the back-stack yet (see _commit).
			var direction = this._hasNextKnown ? 'next' : 'first';
			return this._move({ direction: direction, append: false, cursor: this._forwardCursor(), implicit: direction === 'first' });
		};

		/** @returns {Promise} */
		PaginationInstance.prototype.prev = function() {
			if (!this._computeHasPrev()) { return Promise.resolve(this.getState()); }
			var s = this._state;
			if (s.mode === 'offset') {
				return this._move({ direction: 'prev', append: false, page: s.page - 1 });
			}
			var target = this._cursorStack.length ? this._cursorStack[this._cursorStack.length - 1] : null;
			return this._move({ direction: 'prev', append: false, cursor: target });
		};

		/** @returns {Promise} */
		PaginationInstance.prototype.first = function() {
			var s = this._state;
			if (s.mode === 'offset') {
				return this._move({ direction: 'first', append: false, page: 1 });
			}
			return this._move({ direction: 'first', append: false, cursor: null });
		};

		/** @returns {Promise} Offset mode, with a known total, only. */
		PaginationInstance.prototype.last = function() {
			var s = this._state;
			if (s.mode !== 'offset' || s.totalPages == null) {
				logWarn('[Tabla.Pagination] last() needs offset mode and a known total');
				return Promise.resolve(this.getState());
			}
			return this._move({ direction: 'last', append: false, page: s.totalPages });
		};

		/** @param {number} page @returns {Promise} Offset mode only. */
		PaginationInstance.prototype.goTo = function(page) {
			var s = this._state;
			if (s.mode !== 'offset') {
				logWarn('[Tabla.Pagination] goTo() needs offset mode (this instance is cursor mode)');
				return Promise.resolve(this.getState());
			}
			var target = clampInt(page, 1, s.totalPages || null, s.page);
			if (target === s.page) { return Promise.resolve(this.getState()); }
			return this._move({ direction: 'goto', append: false, page: target });
		};

		/**
		 * Fetches the next page/cursor and accumulates (does not replace). Called by a person (a
		 * "Load more" button, host code), it also resumes an infinite scroll that paused for
		 * maxAutoLoads or a failed load - the sentinel itself calls _loadMore(), which doesn't.
		 * @returns {Promise}
		 */
		PaginationInstance.prototype.loadMore = function() {
			// a press that can't do anything right now (busy, disabled) doesn't reset auto-loading
			if (this._state.loading || this.options.disabled || this._destroyed) { return Promise.resolve(this.getState()); }
			this._resumeAuto();
			return this._loadMore();
		};

		PaginationInstance.prototype._loadMore = function() {
			if (!this._computeHasNext()) { return Promise.resolve(this.getState()); }
			var s = this._state;
			if (s.mode === 'offset') {
				// Nothing accumulated at the current page yet (a fresh instance, or right after
				// reset()) means that page itself hasn't been fetched - get it, not the one
				// after it.
				var target = s.loaded > 0 ? s.page + 1 : s.page;
				return this._move({ direction: 'next', append: true, page: target });
			}
			var direction = this._hasNextKnown ? 'next' : 'first';
			return this._move({ direction: direction, append: true, cursor: this._forwardCursor(), implicit: direction === 'first' });
		};

		/** @param {number} size @returns {Promise} */
		PaginationInstance.prototype.setPageSize = function(size) {
			var s = this._state;
			// _move() would refuse the reload, leaving the new size over the old page's items
			if (s.loading || this.options.disabled || this._destroyed) { return Promise.resolve(this.getState()); }
			var newSize = this._validatePageSize(size, this.options.maxPageSize, s.pageSize);
			if (newSize === s.pageSize) { return Promise.resolve(this.getState()); }

			var firstItemOffset = isAllPageSize(s.pageSize) ? 0 : (s.page - 1) * s.pageSize;
			this.options.pageSize = newSize;
			s.pageSize = newSize;

			// A page size baked into a cursor makes every cursor held so far invalid.
			if (s.mode === 'cursor') {
				return this._move({ direction: 'first', append: false, cursor: null });
			}

			var targetPage;
			if (this.options.pageSizeResets === 'first') {
				targetPage = 1;
			} else {
				targetPage = isAllPageSize(newSize) ? 1 : Math.floor(firstItemOffset / newSize) + 1;
			}
			return this._move({ direction: 'goto', append: false, page: Math.max(1, targetPage) });
		};

		/**
		 * Back to the first page/cursor, loaded count cleared, any load in flight cancelled; then
		 * the first page is loaded - unless { load: false }: a host that has just emptied its own
		 * list (and will load again later, or not) wants the start position without a request.
		 * @param {Object} [opts]
		 * @returns {Promise}
		 */
		PaginationInstance.prototype.reset = function(opts) {
			this._cursorStack = [];
			this._hasNextKnown = false;
			this._hasNextGuess = true;
			this._state.loaded = 0;
			this._state.error = null;
			if (this._controller) { try { this._controller.abort(); } catch (e) { /* noop */ } }
			// every guard() token handed out so far is stale now, the host's own included
			this._seq++;
			this._pendingReq = null;
			this._failedReq = null;
			this._state.loading = false;
			this._resumeAuto();
			if (opts && opts.load === false) {
				var s = this._state;
				s.page = 1;
				s.cursor = this.options.mode === 'cursor' ? (this.options.cursor || null) : null;
				s.nextCursor = null;
				s.prevCursor = null;
				s.total = this.options.total;
				this._recomputeWindow();
				this._emitChange(null);
				return Promise.resolve(this.getState());
			}
			if (this._state.mode === 'offset') {
				return this._move({ direction: 'first', append: false, page: 1 });
			}
			return this._move({ direction: 'first', append: false, cursor: null });
		};

		/**
		 * Try the load that just failed again - the Try again button. A failed next() in cursor
		 * mode is tried as that next() again (reload() would fetch the page still shown); with
		 * nothing failed, the same as reload().
		 * @returns {Promise}
		 */
		PaginationInstance.prototype.retry = function() {
			var failed = this._failedReq;
			if (!failed) { return this.reload(); }
			this._failedReq = null;
			if (failed.append) { this._resumeAuto(); }
			var req = {};
			for (var k in failed) {
				if (failed.hasOwnProperty(k) && k !== 'announced') { req[k] = failed[k]; }
			}
			return this._move(req);
		};

		/** @returns {Promise} Re-fetches the current position (does not move). */
		PaginationInstance.prototype.reload = function() {
			var s = this._state;
			if (s.mode === 'offset') {
				return this._move({ direction: 'reload', append: false, page: s.page });
			}
			return this._move({ direction: 'reload', append: false, cursor: s.cursor });
		};

		// -------------------------------------------------------------------
		// Visibility / enable / disable / destroy
		// -------------------------------------------------------------------

		PaginationInstance.prototype.enable = function() {
			this.options.disabled = false;
			this._emitChange(null);
			// the sentinel may have come into view while disabled (it was ignored then)
			if (this._auto) { this._scheduleRecheck(); }
			return this;
		};

		PaginationInstance.prototype.disable = function() {
			this.options.disabled = true;
			this._emitChange(null);
			return this;
		};

		PaginationInstance.prototype.refresh = function() {
			this._emitChange(null);
			return this;
		};

		// Shows and hides the controls, never the container they were drawn into
		PaginationInstance.prototype.show = function() {
			if (this._ui) {
				this._ui.root.el.style.display = '';
				this._ui.root.attr('aria-hidden', 'false');
			}
			return this;
		};

		PaginationInstance.prototype.hide = function() {
			if (this._ui) {
				this._ui.root.el.style.display = 'none';
				this._ui.root.attr('aria-hidden', 'true');
			}
			return this;
		};

		PaginationInstance.prototype.destroy = function() {
			if (this._destroyed) { return; }
			this._destroyed = true;
			if (this._controller) { try { this._controller.abort(); } catch (e) { /* noop */ } }
			this._controller = null;
			this._pendingReq = null;
			this._teardownInfinite();
			this._teardownControls();
			// a later instance given the same id owns the entry now
			if (PaginationInstance.__registry && PaginationInstance.__registry.get(this.id) === this) {
				PaginationInstance.__registry.unregister(this.id);
			}
		};

		// -------------------------------------------------------------------
		// Controls
		// -------------------------------------------------------------------
		// Built once, then updated in place by _render() - only the page-number buttons are
		// rebuilt - so the button a keyboard user is on keeps focus across page changes. A button
		// that can't be used right now is aria-disabled, not disabled: a disabled button drops
		// focus to <body> (pressing "Next" onto the last page would lose the user's place).

		PaginationInstance.prototype._text = function(name, params) {
			var label = this.options.labels && this.options.labels[name];
			if (typeof label === 'function') { return String(label(params || {})); }
			if (typeof label === 'string') { return fillText(label, params); }
			return TEXT[name](params);
		};

		PaginationInstance.prototype._resolveControls = function() {
			var o = this.options;
			if (!this.container) { return 'none'; }
			var controls = o.controls;
			if (controls == null) {
				return o.infinite ? 'loadmore' : (o.mode === 'cursor' ? 'simple' : 'pages');
			}
			if (CONTROLS.indexOf(controls) === -1) {
				logWarn('[Tabla.Pagination] Unknown controls "' + controls + '", using the default');
				return o.infinite ? 'loadmore' : (o.mode === 'cursor' ? 'simple' : 'pages');
			}
			if (controls === 'pages' && o.mode === 'cursor') {
				logWarn('[Tabla.Pagination] Numbered pages need offset mode; cursor mode uses "simple"');
				return 'simple';
			}
			return controls;
		};

		PaginationInstance.prototype._buildControls = function() {
			var self = this;
			var o = this.options;
			var controls = this._controls = this._resolveControls();
			if (controls === 'none') { return; }

			var ui = this._ui = {};
			ui.root = D.create(controls === 'loadmore' ? 'div' : 'nav')
				.classAdd('tabla-pagination', 'tabla-pagination--' + controls);
			if (o.density === 'compact' || o.density === 'comfortable') { ui.root.classAdd('tabla-pagination--' + o.density); }
			if (o.className) { ui.root.classAdd(o.className); }

			if (controls === 'loadmore') {
				ui.more = D.create('button').attr('type', 'button')
					.classAdd('tabla-pagination__more')
					.attr('data-action', 'more')
					.appendTo(ui.root);
				// focusable, so focus has somewhere to go when the button it was on disappears
				ui.end = D.create('p').classAdd('tabla-pagination__end')
					.attr('tabindex', '-1')
					.attr('hidden', true)
					.appendTo(ui.root);
			} else {
				ui.list = D.create('ul').classAdd('tabla-pagination__list').appendTo(ui.root);
				if (o.showFirstLast && controls === 'pages') { ui.first = this._navButton('first', '\u00ab'); }
				ui.prev = this._navButton('prev', '\u2039');
				if (controls === 'simple') {
					ui.current = D.create('li').classAdd('tabla-pagination__current').appendTo(ui.list);
				}
				ui.next = this._navButton('next', '\u203a');
				if (o.showFirstLast && controls === 'pages') { ui.last = this._navButton('last', '\u00bb'); }
			}

			ui.status = D.create('div').classAdd('tabla-pagination__status').attr('hidden', true).appendTo(ui.root);
			ui.statusText = D.create('span').classAdd('tabla-pagination__status-text').appendTo(ui.status);
			if (controls !== 'loadmore') {
				// in 'loadmore' the Load more button itself becomes "Try again"
				ui.retry = D.create('button').attr('type', 'button')
					.classAdd('tabla-pagination__retry')
					.attr('data-action', 'retry')
					.appendTo(ui.status);
			}

			ui.meta = D.create('div').classAdd('tabla-pagination__meta').appendTo(ui.root);
			ui.info = D.create('p').classAdd('tabla-pagination__info').attr('hidden', true).appendTo(ui.meta);

			if (Array.isArray(o.pageSizes) && o.pageSizes.length) {
				ui.sizeLabel = D.create('label').classAdd('tabla-pagination__size').appendTo(ui.meta);
				ui.sizeText = D.create('span').classAdd('tabla-pagination__size-text').appendTo(ui.sizeLabel);
				ui.size = D.create('select').classAdd('tabla-pagination__size-select').appendTo(ui.sizeLabel);
			}

			ui.root.appendTo(this.container);

			this._onClick = function(e) {
				var target = e.target && e.target.closest ? e.target.closest('[data-action]') : null;
				if (!target || !ui.root.el.contains(target)) { return; }
				if (target.getAttribute('aria-disabled') === 'true') { return; }
				self._act(target.getAttribute('data-action'), target);
			};
			ui.root.on('click', this._onClick);

			if (ui.size) {
				this._onSizeChange = function() {
					self.setPageSize(parseInt(ui.size.el.value, 10));
					// refused while busy: the picker goes back to the size in use
					if (self._ui) { ui.size.el.value = String(self._state.pageSize); }
				};
				ui.size.on('change', this._onSizeChange);
			}

			// a rotation or a resized sidebar changes how many page numbers fit
			if (controls === 'pages' && typeof window.ResizeObserver === 'function') {
				var lastWidth = -1;
				this._resizeObserver = new window.ResizeObserver(function(entries) {
					var width = Math.round(entries[0].contentRect.width);
					if (width === lastWidth || self._destroyed) { return; }
					lastWidth = width;
					self._render();
				});
				this._resizeObserver.observe(ui.root.el);
			}

			// script-built text follows a language change
			this._unsubscribeI18n = onLocaleChange(function() { self._render(); });
		};

		PaginationInstance.prototype._teardownControls = function() {
			var ui = this._ui;
			if (this._unsubscribeI18n) {
				this._unsubscribeI18n();
				this._unsubscribeI18n = null;
			}
			if (this._resizeObserver) {
				this._resizeObserver.disconnect();
				this._resizeObserver = null;
			}
			if (!ui) { return; }
			ui.root.off('click', this._onClick);
			if (ui.size) { ui.size.off('change', this._onSizeChange); }
			ui.root.remove();
			this._ui = null;
		};

		PaginationInstance.prototype._navButton = function(action, glyph) {
			var li = D.create('li').classAdd('tabla-pagination__item').appendTo(this._ui.list);
			var btn = D.create('button').attr('type', 'button')
				.classAdd('tabla-pagination__btn', 'tabla-pagination__' + action)
				.attr('data-action', action)
				.appendTo(li);
			D.create('span').attr('aria-hidden', 'true').text(glyph).appendTo(btn);
			return btn;
		};

		PaginationInstance.prototype._act = function(action, target) {
			switch (action) {
				case 'first': return this.first();
				case 'prev': return this.prev();
				case 'next': return this.next();
				case 'last': return this.last();
				case 'page': return this.goTo(parseInt(target.getAttribute('data-page'), 10));
				case 'more': return this.loadMore();
				case 'retry': return this.retry();
			}
		};

		PaginationInstance.prototype._setUsable = function(btn, usable) {
			btn.attr('aria-disabled', usable ? null : 'true');
			btn.classToggle('is-disabled', !usable);
		};

		PaginationInstance.prototype._render = function() {
			var ui = this._ui;
			if (!ui || this._destroyed) { return; }
			var s = this.getState();
			var controls = this._controls;
			var busy = s.loading;
			var usable = !busy && !s.disabled;

			ui.root.attr('aria-busy', busy ? 'true' : null);
			ui.root.classToggle('is-loading', busy);
			ui.root.classToggle('is-disabled', !!s.disabled);
			if (controls !== 'loadmore') { ui.root.attr('aria-label', this._text('label')); }

			if (controls === 'loadmore') {
				this._renderLoadMore(s, usable);
			} else {
				if (ui.first) { this._renderNav(ui.first, this._text('first'), usable && s.hasPrev); }
				this._renderNav(ui.prev, this._text('previous'), usable && s.hasPrev);
				this._renderNav(ui.next, this._text('next'), usable && s.hasNext);
				if (ui.last) { this._renderNav(ui.last, this._text('last'), usable && s.totalPages != null && s.page < s.totalPages); }
				if (controls === 'pages') { this._renderPageButtons(s, usable); }
				if (ui.current) { ui.current.text(this._pageLabel(s)); }
				var single = this.options.hideSinglePage && !s.hasPrev && !s.hasNext &&
					(s.totalPages != null ? s.totalPages <= 1 : this._hasNextKnown);
				ui.list.attr('hidden', single ? true : null);
				ui.root.classToggle('tabla-pagination--single', !!single);
			}

			// the error line ("Try again" lives here, except in 'loadmore' where the button is it)
			ui.status.attr('hidden', s.error ? null : true);
			ui.statusText.text(s.error ? this._text(controls === 'loadmore' ? 'loadError' : 'pageError') : '');
			if (ui.retry) {
				ui.retry.text(this._text('tryAgain'));
				this._setUsable(ui.retry, !busy && !s.disabled);
			}

			var info = this.options.showInfo ? this._infoText(s) : '';
			ui.info.text(info);
			ui.info.attr('hidden', info ? null : true);
			// an empty meta row would still take a gap's width beside the list (it pushed a
			// right-aligned pager 1rem in from the edge)
			ui.meta.attr('hidden', info || ui.size ? null : true);

			if (ui.size) { this._renderSizeSelect(s); }
		};

		PaginationInstance.prototype._renderNav = function(btn, label, usable) {
			btn.attr('aria-label', label);
			this._setUsable(btn, usable);
		};

		PaginationInstance.prototype._pageLabel = function(s) {
			return s.totalPages != null ?
				this._text('pageOf', { page: formatNumber(s.page), total: formatNumber(s.totalPages) }) :
				this._text('page', { page: formatNumber(s.page) });
		};

		// The page numbers that fit, by measuring: the widest layout first (the configured window,
		// with first/last when asked for), then without first/last (page 1 and the last page are
		// in the window anyway), then narrower windows down to the smallest (1 … n … last), then
		// just the current page between prev and next - the first one whose row fits the root.
		// Measured rather than estimated: 2- and 3-digit page numbers are wider than the arrows,
		// and density and the 44 px phone targets come from the stylesheet. Not in the document
		// (nothing to measure): the first layout.
		PaginationInstance.prototype._layouts = function(s) {
			var configured = Math.max(5, parseInt(this.options.maxButtons, 10) || 7);
			var out = [];
			var seen = {};
			var add = function(pages, firstLast) {
				var key = pages.join(',') + (firstLast ? '+' : '');
				if (!seen[key]) { seen[key] = 1; out.push({ pages: pages, firstLast: firstLast }); }
			};
			if (s.totalPages == null) {
				add([s.page], !!this._ui.first);
				add([s.page], false);
				return out;
			}
			var widest = pageWindow(s.page, s.totalPages, configured);
			if (this._ui.first) { add(widest, true); }
			for (var m = configured; m >= 5; m--) {
				// a window the size of the whole range is just every page
				add(pageWindow(s.page, s.totalPages, Math.min(m, s.totalPages)), false);
			}
			add([s.page], false);
			return out;
		};

		PaginationInstance.prototype._renderPageButtons = function(s, usable) {
			var ui = this._ui;
			var active = document.activeElement;
			var focusedPage = active && ui.root.el.contains(active) && active.hasAttribute('data-page') ?
				active.getAttribute('data-page') : null;

			// exact widths: scrollWidth/clientWidth round, and a list 0.4px too wide still overflows
			var width = ui.root.el.getBoundingClientRect().width;
			// nothing they show has changed (a setLoading() that ends as it began, a callback's
			// refresh()): no rebuild, and none of the layout measuring below
			var key = [s.page, s.totalPages, usable, width, this._text('page', { page: formatNumber(1) })].join('|');
			if (ui.pagesKey === key) { return; }
			ui.pagesKey = key;
			var layouts = this._layouts(s);
			for (var i = 0; i < layouts.length; i++) {
				this._drawPages(s, usable, layouts[i]);
				if (!width || ui.list.el.getBoundingClientRect().width <= width + 0.01) { break; }
			}

			// the page button that had focus was rebuilt: put focus back on it, or - if it's no
			// longer drawn - on the current page
			if (focusedPage !== null) {
				var refocus = ui.list.el.querySelector('[data-page="' + focusedPage + '"]') ||
					ui.list.el.querySelector('[aria-current="page"]');
				if (refocus) { refocus.focus(); }
			}
		};

		PaginationInstance.prototype._drawPages = function(s, usable, layout) {
			var ui = this._ui;
			var self = this;
			if (ui.first) {
				ui.first.el.parentNode.hidden = !layout.firstLast;
				ui.last.el.parentNode.hidden = !layout.firstLast;
			}

			var old = ui.list.el.querySelectorAll('.tabla-pagination__item--page, .tabla-pagination__ellipsis');
			for (var i = 0; i < old.length; i++) { old[i].parentNode.removeChild(old[i]); }

			var before = ui.next.el.parentNode;
			layout.pages.forEach(function(page) {
				var li;
				if (page === 'gap') {
					li = D.create('li').classAdd('tabla-pagination__ellipsis').attr('aria-hidden', 'true').text('\u2026');
				} else {
					li = D.create('li').classAdd('tabla-pagination__item', 'tabla-pagination__item--page');
					var current = page === s.page;
					var btn = D.create('button').attr('type', 'button')
						.classAdd('tabla-pagination__btn', 'tabla-pagination__page')
						.attr('data-action', 'page')
						.attr('data-page', String(page))
						.attr('aria-label', self._text('page', { page: formatNumber(page) }))
						.text(formatNumber(page))
						.appendTo(li);
					btn.classToggle('is-current', current);
					btn.attr('aria-current', current ? 'page' : null);
					self._setUsable(btn, usable && !current);
				}
				ui.list.el.insertBefore(li.el, before);
			});
		};

		PaginationInstance.prototype._renderLoadMore = function(s, usable) {
			var ui = this._ui;
			var ended = !s.hasNext && (s.loaded > 0 || this._hasNextKnown);
			var failed = !!s.error;
			var hadFocus = document.activeElement === ui.more.el;

			ui.more.text(failed ? this._text('tryAgain') : (s.loading ? this._text('loading') : this._text('loadMore')));
			ui.more.classToggle('is-loading', !!s.loading);
			ui.more.classToggle('is-retry', failed);
			this._setUsable(ui.more, usable);
			ui.more.attr('hidden', ended && !failed ? true : null);

			ui.end.text(this._text('allLoaded'));
			ui.end.attr('hidden', ended && !failed ? null : true);

			// the button someone just used is gone (the end was reached): don't drop them on <body>
			if (hadFocus && ended && !failed) { ui.end.el.focus(); }
		};

		PaginationInstance.prototype._infoText = function(s) {
			var start;
			var end;
			if (this._controls === 'loadmore') {
				if (!s.loaded) { return ''; }
				start = 1;
				end = s.loaded;
			} else {
				if (s.mode !== 'offset') { return ''; }
				if (s.total === 0) { return ''; }
				start = s.start;
				// an unknown total: what this page actually holds, once it has loaded
				end = s.total != null ? s.end : s.offset + (s.loaded || 0);
				if (s.total == null && !s.loaded) { return ''; }
			}
			if (s.mode === 'offset' && s.total != null) {
				return this._text('showing', { start: formatNumber(start), end: formatNumber(end), total: formatNumber(s.total) });
			}
			return this._text('showingNoTotal', { start: formatNumber(start), end: formatNumber(end) });
		};

		PaginationInstance.prototype._renderSizeSelect = function(s) {
			var ui = this._ui;
			var self = this;
			var sizes = this.options.pageSizes.slice();
			if (s.mode === 'cursor') { sizes = sizes.filter(function(n) { return n !== -1; }); }
			if (sizes.indexOf(s.pageSize) === -1) { sizes.push(s.pageSize); }
			sizes.sort(function(a, b) { return (a === -1 ? Infinity : a) - (b === -1 ? Infinity : b); });

			ui.sizeText.text(this._text('pageSize'));
			var select = ui.size.el;
			var labels = sizes.map(function(n) { return n === -1 ? self._text('all') : formatNumber(n); });
			// rebuilt only when the choice or its language changes: every render rebuilding it
			// closed a picker someone had open when a page landed
			var key = sizes.join(',') + '|' + labels.join(',');
			if (ui.sizeKey !== key) {
				ui.sizeKey = key;
				select.innerHTML = '';
				sizes.forEach(function(n, i) {
					var option = document.createElement('option');
					option.value = String(n);
					option.textContent = labels[i];
					select.appendChild(option);
				});
			}
			select.value = String(s.pageSize);
			// busy is aria-disabled, as the buttons are: a disabled select drops the focus of the
			// keyboard user who just changed it to <body>
			select.disabled = !!s.disabled;
			ui.size.attr('aria-disabled', s.loading ? 'true' : null);
		};

		// -------------------------------------------------------------------
		// Screen-reader announcements
		// -------------------------------------------------------------------

		PaginationInstance.prototype._announces = function() {
			var a = this.options.announce;
			return a == null ? !!this._ui : !!a;
		};

		PaginationInstance.prototype._say = function(message, assertive) {
			if (!message || !this._announces() || !Announce) { return; }
			if (assertive && typeof Announce.assertive === 'function') {
				Announce.assertive(message);
			} else if (typeof Announce.polite === 'function') {
				Announce.polite(message);
			}
		};

		// What a completed navigation says: the page reached, or for a load-more how many more
		// items arrived (not the very first batch) and whether that was the end. A reload, the
		// implicit first load, and page moves in a load-more list say nothing.
		PaginationInstance.prototype._announceResult = function(req, loadedBefore) {
			if (!req || req.announced) { return; }
			var s = this.getState();
			if (req.append) {
				var parts = [];
				var added = (s.loaded || 0) - (loadedBefore || 0);
				if (loadedBefore > 0 && added > 0) { parts.push(this._text('loadedMore', { count: added })); }
				if (!s.hasNext && (loadedBefore > 0 || added > 0)) { parts.push(this._text('allLoaded')); }
				this._say(parts.join('. '));
				return;
			}
			if (req.direction === 'reload' || req.implicit) { return; }
			if (this._controls === 'loadmore' || this.options.infinite) { return; }
			this._say(this._pageLabel(s));
		};

		// -------------------------------------------------------------------
		// Infinite scroll: a sentinel element, watched with an IntersectionObserver
		// -------------------------------------------------------------------
		// There is no scroll listener fallback: without IntersectionObserver, auto-loading is
		// paused ('unsupported') and a "Load more" control does the job.

		PaginationInstance.prototype._setupInfinite = function() {
			var inf = this.options.infinite;
			var self = this;
			var auto = this._auto = {
				count: 0,
				paused: false,
				reason: null,
				sentinel: null,
				ownSentinel: false,
				root: null,
				observer: null,
				recheck: null
			};

			var sentinel = resolveElement(inf.sentinel);
			if (!sentinel && inf.sentinel) {
				logWarn('[Tabla.Pagination] infinite.sentinel not found:', inf.sentinel);
			}
			if (!sentinel && this.container) {
				sentinel = D.create('div')
					.classAdd('tabla-pagination__sentinel')
					.attr('aria-hidden', 'true')
					.appendTo(this.container)
					.el;
				auto.ownSentinel = true;
			}
			if (!sentinel) {
				logWarn('[Tabla.Pagination] infinite needs a container or infinite.sentinel; auto-loading is off');
				this._pauseAuto('no-sentinel');
				return;
			}
			auto.sentinel = sentinel;
			auto.root = resolveElement(inf.root);

			if (typeof window.IntersectionObserver !== 'function') {
				this._pauseAuto('unsupported');
				return;
			}

			auto.observer = new window.IntersectionObserver(function(entries) {
				for (var i = 0; i < entries.length; i++) {
					if (entries[i].isIntersecting) { self._onSentinel(); }
				}
			}, { root: auto.root, rootMargin: inf.rootMargin, threshold: 0 });
			auto.observer.observe(sentinel);
		};

		PaginationInstance.prototype._teardownInfinite = function() {
			var auto = this._auto;
			if (!auto) { return; }
			this._cancelRecheck();
			if (auto.observer) { auto.observer.disconnect(); }
			if (auto.ownSentinel && auto.sentinel && auto.sentinel.parentNode) {
				auto.sentinel.parentNode.removeChild(auto.sentinel);
			}
			auto.observer = null;
			auto.sentinel = null;
		};

		// The sentinel is in view (or the post-load re-check found it still is): load the next page,
		// unless something says not to.
		PaginationInstance.prototype._onSentinel = function() {
			var auto = this._auto;
			if (!auto || auto.paused || this._destroyed || this.options.disabled) { return; }
			if (this._state.loading || !this._computeHasNext()) { return; }

			var max = this.options.infinite.maxAutoLoads;
			if (max && auto.count >= max) {
				this._pauseAuto('max');
				this._emitChange(null);
				return;
			}
			auto.count++;
			this._loadMore();
		};

		PaginationInstance.prototype._pauseAuto = function(reason) {
			if (!this._auto) { return; }
			this._auto.paused = true;
			this._auto.reason = reason;
		};

		// Back to auto-loading after a manual loadMore() or reset() - except when it can never work
		// (no IntersectionObserver, or nothing to watch).
		PaginationInstance.prototype._resumeAuto = function() {
			var auto = this._auto;
			if (!auto) { return; }
			auto.count = 0;
			if (auto.reason === 'unsupported' || auto.reason === 'no-sentinel') { return; }
			auto.paused = false;
			auto.reason = null;
		};

		// After a result lands: once the host has had a frame to draw it, is the sentinel still in
		// view? (An IntersectionObserver won't say so again if it never left.)
		PaginationInstance.prototype._scheduleRecheck = function() {
			var self = this;
			var auto = this._auto;
			if (!auto || !auto.observer || auto.recheck) { return; }
			var run = function() {
				auto.recheck = null;
				if (!self._destroyed && self._sentinelInView()) { self._onSentinel(); }
			};
			if (typeof window.requestAnimationFrame === 'function') {
				auto.recheck = { raf: window.requestAnimationFrame(run) };
			} else {
				auto.recheck = { timeout: setTimeout(run, 16) };
			}
		};

		PaginationInstance.prototype._cancelRecheck = function() {
			var auto = this._auto;
			if (!auto || !auto.recheck) { return; }
			if (auto.recheck.raf != null && typeof window.cancelAnimationFrame === 'function') {
				window.cancelAnimationFrame(auto.recheck.raf);
			}
			if (auto.recheck.timeout != null) { clearTimeout(auto.recheck.timeout); }
			auto.recheck = null;
		};

		// Geometry, measured now: the sentinel against its root (or the viewport), grown by the px
		// parts of rootMargin. Used only for the re-check; the observer drives everything else.
		PaginationInstance.prototype._sentinelInView = function() {
			var auto = this._auto;
			var el = auto && auto.sentinel;
			if (!el || !el.isConnected || !el.getClientRects().length) { return false; }
			var r = el.getBoundingClientRect();
			var b = auto.root ? auto.root.getBoundingClientRect() : {
				top: 0,
				left: 0,
				bottom: window.innerHeight || document.documentElement.clientHeight,
				right: window.innerWidth || document.documentElement.clientWidth
			};
			var m = parseMargin(this.options.infinite.rootMargin);
			return r.top <= b.bottom + m[2] && r.bottom >= b.top - m[0] &&
				r.left <= b.right + m[1] && r.right >= b.left - m[3];
		};

		// -------------------------------------------------------------------
		// Events
		// -------------------------------------------------------------------

		PaginationInstance.prototype._emit = function(name, detail) {
			detail = detail || {};
			detail.id = this.id;
			if (Bus) {
				Bus.emit('tabla:pagination:' + name, detail);
			}
			if (this.container && this.container.el) {
				this.container.trigger('tabla.pagination.' + name, detail);
			}
		};

		// The normalized request a host needs to run its own fetch for the navigation that is
		// either already committed (an offset replace-nav) or in flight (load-more/cursor mode).
		// Shares its shape with what load(req) itself receives, minus `signal`.
		PaginationInstance.prototype._describeChangeReq = function(req) {
			if (!req) { return null; }
			var described = this._describeRequest(req, null);
			delete described.signal;
			return described;
		};

		// meta.navigate is true only for the change a navigation makes (next(), goTo(), loadMore()...):
		// the one a host that loads its own data acts on. The changes it then causes itself
		// (setLoading(), setResult()) carry the same req but navigate: false, so acting on
		// meta.navigate alone never loops.
		PaginationInstance.prototype._emitChange = function(req, navigate) {
			this._render();
			var state = this.getState();
			var meta = { req: this._describeChangeReq(req), navigate: !!navigate };
			// a throwing onChange inside _move() would otherwise leave the load unstarted and
			// state.loading true, refusing every later navigation
			this._callback('onChange', state, meta);
			this._emit('change', { state: state, req: meta.req, navigate: meta.navigate });
		};

		// =========================================================================
		// Public factory
		// =========================================================================

		var Pager = {
			/**
			 * @param {string|Element|null} container - a selector/Element to draw the controls
			 *        into, or null/undefined to run headless
			 * @param {Object} [options]
			 * @returns {PaginationInstance}
			 */
			init: function(container, options) {
				return new PaginationInstance(container, options);
			},

			/** @param {string|Element} idOrElement @returns {PaginationInstance|null} */
			getInstance: function(idOrElement) {
				if (!PaginationInstance.__registry) { return null; }
				if (typeof idOrElement === 'string') {
					var byId = PaginationInstance.__registry.get(idOrElement);
					if (byId) { return byId; }
				}
				return PaginationInstance.__registry.getByElement(idOrElement);
			},

			/** @param {string|Element} idOrElement */
			destroy: function(idOrElement) {
				var instance = Pager.getInstance(idOrElement);
				if (instance) { instance.destroy(); }
			},

			destroyAll: function() {
				if (PaginationInstance.__registry) { PaginationInstance.__registry.destroyAll(); }
			},

			DEFAULTS: DEFAULTS
		};


		return Pager;
	})();

	// =========================================================================
	// Dropdowns
	// =========================================================================

	var MENU_FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

	/**
	 * Open and close a menu from its button: click, Enter, Space, the arrow keys,
	 * Home, End, Escape and a click anywhere else
	 * @param {HTMLElement} toggle - The button
	 * @param {HTMLElement} menu - The menu it opens
	 * @param {Object} [options]
	 * @param {boolean} [options.keepOpen] - A click inside the menu leaves it open (a checklist)
	 * @param {Function} [options.onOpen]
	 * @param {Function} [options.onClose]
	 * @returns {{ open: Function, close: Function, toggle: Function, isOpen: Function, destroy: Function }}
	 */
	function wireDropdown(toggle, menu, options) {
		options = options || {};
		var opened = false;

		function items() {
			return Array.prototype.slice.call(menu.querySelectorAll(MENU_FOCUSABLE)).filter(function(el) {
				return !el.classList.contains('disabled') && el.offsetParent !== null;
			});
		}

		function place() {
			menu.classList.remove('tabla-menu-end', 'tabla-menu-up');
			var rect = menu.getBoundingClientRect();
			if (rect.right > window.innerWidth - 4) {
				menu.classList.add('tabla-menu-end');
			}
			if (rect.bottom > window.innerHeight - 4 && rect.height < toggle.getBoundingClientRect().top) {
				menu.classList.add('tabla-menu-up');
			}
		}

		function onDocumentDown(e) {
			if (!menu.contains(e.target) && !toggle.contains(e.target)) {
				close(false);
			}
		}

		function onDocumentKey(e) {
			if (e.key === 'Escape' || e.key === 'Esc') {
				e.preventDefault();
				close(true);
			}
		}

		function open(focusFirst) {
			if (opened) { return; }
			opened = true;
			menu.classList.add('tabla-menu-open');
			toggle.setAttribute('aria-expanded', 'true');
			place();
			document.addEventListener('mousedown', onDocumentDown, true);
			document.addEventListener('keydown', onDocumentKey, true);
			if (focusFirst) {
				var list = items();
				if (list.length) { list[0].focus(); }
			}
			if (typeof options.onOpen === 'function') { options.onOpen(); }
		}

		function close(refocus) {
			if (!opened) { return; }
			opened = false;
			menu.classList.remove('tabla-menu-open', 'tabla-menu-end', 'tabla-menu-up');
			toggle.setAttribute('aria-expanded', 'false');
			document.removeEventListener('mousedown', onDocumentDown, true);
			document.removeEventListener('keydown', onDocumentKey, true);
			if (refocus) { toggle.focus(); }
			if (typeof options.onClose === 'function') { options.onClose(); }
		}

		function onToggleClick(e) {
			e.preventDefault();
			if (toggle.disabled || toggle.classList.contains('disabled')) { return; }
			if (opened) { close(false); } else { open(e.detail === 0); }
		}

		function onToggleKey(e) {
			if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
				e.preventDefault();
				open(false);
				var list = items();
				if (list.length) { list[e.key === 'ArrowDown' ? 0 : list.length - 1].focus(); }
			}
		}

		function onMenuKey(e) {
			var list = items();
			var at = list.indexOf(document.activeElement);
			var next = -1;
			if (e.key === 'ArrowDown') { next = at < list.length - 1 ? at + 1 : 0; }
			else if (e.key === 'ArrowUp') { next = at > 0 ? at - 1 : list.length - 1; }
			else if (e.key === 'Home') { next = 0; }
			else if (e.key === 'End') { next = list.length - 1; }
			else if (e.key === 'Tab') { close(false); return; }
			if (next !== -1 && list[next]) {
				e.preventDefault();
				list[next].focus();
			}
		}

		function onMenuClick(e) {
			if (options.keepOpen) { return; }
			var item = e.target.closest('.tabla-menu-item');
			if (item && !item.classList.contains('disabled') && !item.querySelector('input')) {
				close(true);
			}
		}

		toggle.setAttribute('aria-haspopup', 'true');
		toggle.setAttribute('aria-expanded', 'false');
		toggle.addEventListener('click', onToggleClick);
		toggle.addEventListener('keydown', onToggleKey);
		menu.addEventListener('keydown', onMenuKey);
		menu.addEventListener('click', onMenuClick);

		return {
			open: function() { open(false); },
			close: function() { close(false); },
			toggle: function() { if (opened) { close(false); } else { open(false); } },
			isOpen: function() { return opened; },
			destroy: function() {
				close(false);
				toggle.removeEventListener('click', onToggleClick);
				toggle.removeEventListener('keydown', onToggleKey);
				menu.removeEventListener('keydown', onMenuKey);
				menu.removeEventListener('click', onMenuClick);
			}
		};
	}

	// =========================================================================
	// Context Menu
	// =========================================================================

	// One menu at a time, drawn at a point. An item is { id, label, icon, className,
	// disabled, submenu } or { type: 'divider' }. icon is a key of Tabla.icons, or a
	// class name for a page's own icon font.

	var ContextMenu = (function() {
		var current = null;

		function iconFor(item) {
			return item.icon ? iconFrom(item.icon, 'tabla-menu-icon').el : null;
		}

		function build(items, state, depth) {
			var list = document.createElement('ul');
			list.className = 'tabla-menu tabla-context' + (depth ? ' tabla-context-sub' : '');
			list.setAttribute('role', 'menu');
			(items || []).forEach(function(item) {
				var li = document.createElement('li');
				li.setAttribute('role', 'none');
				if (item.divider || item.type === 'divider') {
					li.className = 'tabla-menu-divider';
					li.setAttribute('role', 'separator');
					list.appendChild(li);
					return;
				}
				var btn = document.createElement('button');
				btn.type = 'button';
				btn.className = 'tabla-menu-item' + (item.className ? ' ' + item.className : '');
				btn.setAttribute('role', 'menuitem');
				btn.setAttribute('data-item-id', item.id === undefined || item.id === null ? '' : String(item.id));
				btn.tabIndex = -1;
				var glyph = iconFor(item);
				if (glyph) { btn.appendChild(glyph); }
				var label = document.createElement('span');
				label.className = 'tabla-menu-label';
				label.textContent = item.label === undefined || item.label === null ? '' : String(item.label);
				btn.appendChild(label);
				if (item.shortcut) {
					var kbd = document.createElement('kbd');
					kbd.className = 'tabla-menu-shortcut';
					kbd.textContent = item.shortcut;
					btn.appendChild(kbd);
				}
				if (item.disabled) {
					btn.classList.add('disabled');
					btn.setAttribute('aria-disabled', 'true');
				}
				li.appendChild(btn);
				if (item.submenu && item.submenu.length) {
					li.className = 'tabla-context-parent';
					btn.setAttribute('aria-haspopup', 'true');
					btn.setAttribute('aria-expanded', 'false');
					btn.appendChild(iconEl('chevronRight', 'tabla-menu-chevron').el);
					li.appendChild(build(item.submenu, state, depth + 1));
				}
				state.byButton.push({ button: btn, item: item });
				list.appendChild(li);
			});
			return list;
		}

		function buttonsOf(list) {
			return Array.prototype.filter.call(list.children, function(li) {
				return li.firstElementChild && li.firstElementChild.classList.contains('tabla-menu-item');
			}).map(function(li) { return li.firstElementChild; }).filter(function(btn) {
				return !btn.classList.contains('disabled');
			});
		}

		function openSub(btn, focus) {
			var sub = btn.parentNode.querySelector(':scope > .tabla-context-sub');
			if (!sub) { return; }
			Array.prototype.forEach.call(btn.parentNode.parentNode.querySelectorAll(':scope > .tabla-context-parent'), function(li) {
				if (li !== btn.parentNode) { closeSub(li.firstElementChild); }
			});
			sub.classList.add('tabla-menu-open');
			btn.setAttribute('aria-expanded', 'true');
			sub.classList.remove('tabla-context-sub-left');
			if (sub.getBoundingClientRect().right > window.innerWidth - 4) {
				sub.classList.add('tabla-context-sub-left');
			}
			if (focus) {
				var list = buttonsOf(sub);
				if (list.length) { list[0].focus(); }
			}
		}

		function closeSub(btn) {
			var sub = btn.parentNode.querySelector(':scope > .tabla-context-sub');
			if (!sub) { return; }
			sub.classList.remove('tabla-menu-open');
			btn.setAttribute('aria-expanded', 'false');
		}

		function hide() {
			if (!current) { return; }
			var state = current;
			current = null;
			document.removeEventListener('mousedown', state.onDown, true);
			document.removeEventListener('keydown', state.onKey, true);
			window.removeEventListener('resize', hide);
			window.removeEventListener('scroll', state.onScroll, true);
			if (state.root.parentNode) { state.root.parentNode.removeChild(state.root); }
			if (state.returnFocus && typeof state.returnFocus.focus === 'function' && document.contains(state.returnFocus)) {
				state.returnFocus.focus();
			}
			var options = state.options;
			if (typeof options.onHide === 'function') { options.onHide(); }
			if (typeof options.onClose === 'function') { options.onClose(); }
		}

		/**
		 * Show a menu at a point of the viewport
		 * @param {number|Object} x - clientX, or everything as one object { x, y, items, ... }
		 * @param {number} [y] - clientY
		 * @param {Object} [options]
		 * @param {Array} options.items
		 * @param {string} [options.className]
		 * @param {Function} [options.onSelect] - function(itemId, targetElement, event)
		 * @param {Function} [options.onHide]
		 * @param {number} [options.graceMs] - A press elsewhere this soon after opening leaves it open
		 * @returns {HTMLElement|null} The menu
		 */
		function show(x, y, options) {
			if (x && typeof x === 'object') {
				options = x;
				y = options.y;
				x = options.x;
			}
			options = options || {};
			hide();
			if (!options.items || !options.items.length) { return null; }

			var state = { options: options, byButton: [], returnFocus: document.activeElement, shownAt: Date.now() };
			var root = build(options.items, state, 0);
			if (options.className) {
				String(options.className).split(/\s+/).forEach(function(name) { if (name) { root.classList.add(name); } });
			}
			root.classList.add('tabla-menu-open');
			root.style.left = '0px';
			root.style.top = '0px';
			document.body.appendChild(root);
			state.root = root;

			var rect = root.getBoundingClientRect();
			var left = Math.max(4, Math.min(x || 0, window.innerWidth - rect.width - 4));
			var top = Math.max(4, Math.min(y || 0, window.innerHeight - rect.height - 4));
			root.style.left = left + 'px';
			root.style.top = top + 'px';

			function itemOf(btn) {
				for (var i = 0; i < state.byButton.length; i++) {
					if (state.byButton[i].button === btn) { return state.byButton[i].item; }
				}
				return null;
			}

			function choose(btn, event) {
				var item = itemOf(btn);
				if (!item || item.disabled) { return; }
				if (item.submenu && item.submenu.length) {
					openSub(btn, event.type === 'keydown');
					return;
				}
				var select = options.onSelect;
				hide();
				if (typeof select === 'function') {
					select(item.id, options.target || null, event);
				} else if (typeof item.action === 'function') {
					item.action(event);
				}
			}

			root.addEventListener('click', function(e) {
				var btn = e.target.closest('.tabla-menu-item');
				if (btn && root.contains(btn)) {
					e.preventDefault();
					choose(btn, e);
				}
			});

			root.addEventListener('mouseover', function(e) {
				var btn = e.target.closest('.tabla-menu-item');
				if (!btn) { return; }
				if (btn.getAttribute('aria-haspopup')) {
					openSub(btn, false);
				} else {
					Array.prototype.forEach.call(btn.parentNode.parentNode.querySelectorAll(':scope > .tabla-context-parent'), function(li) {
						closeSub(li.firstElementChild);
					});
				}
			});

			root.addEventListener('contextmenu', function(e) { e.preventDefault(); });

			state.onDown = function(e) {
				if (options.graceMs && Date.now() - state.shownAt < options.graceMs) { return; }
				if (!root.contains(e.target)) { hide(); }
			};

			state.onScroll = function(e) {
				if (!root.contains(e.target)) { hide(); }
			};

			state.onKey = function(e) {
				var active = document.activeElement;
				var list = active && root.contains(active) ? active.parentNode.parentNode : root;
				var buttons = buttonsOf(list);
				var at = buttons.indexOf(active);
				var key = e.key;
				if (key === 'Escape' || key === 'Esc') {
					e.preventDefault();
					if (list !== root) {
						var parentBtn = list.parentNode.firstElementChild;
						closeSub(parentBtn);
						parentBtn.focus();
					} else {
						hide();
					}
				} else if (key === 'ArrowDown') {
					e.preventDefault();
					if (buttons.length) { buttons[at < buttons.length - 1 ? at + 1 : 0].focus(); }
				} else if (key === 'ArrowUp') {
					e.preventDefault();
					if (buttons.length) { buttons[at > 0 ? at - 1 : buttons.length - 1].focus(); }
				} else if (key === 'Home') {
					e.preventDefault();
					if (buttons.length) { buttons[0].focus(); }
				} else if (key === 'End') {
					e.preventDefault();
					if (buttons.length) { buttons[buttons.length - 1].focus(); }
				} else if (key === 'ArrowRight') {
					if (at !== -1 && active.getAttribute('aria-haspopup')) {
						e.preventDefault();
						openSub(active, true);
					}
				} else if (key === 'ArrowLeft') {
					if (list !== root) {
						e.preventDefault();
						var opener = list.parentNode.firstElementChild;
						closeSub(opener);
						opener.focus();
					}
				} else if (key === 'Enter' || key === ' ' || key === 'Spacebar') {
					if (at !== -1) {
						e.preventDefault();
						choose(active, e);
					}
				} else if (key === 'Tab') {
					hide();
				}
			};

			document.addEventListener('mousedown', state.onDown, true);
			document.addEventListener('keydown', state.onKey, true);
			window.addEventListener('resize', hide);
			window.addEventListener('scroll', state.onScroll, true);

			current = state;

			var first = buttonsOf(root);
			if (first.length) { first[0].focus(); }

			if (typeof options.onShow === 'function') { options.onShow(root); }
			return root;
		}

		return {
			show: show,
			hide: hide,
			isVisible: function() { return !!current; },
			element: function() { return current ? current.root : null; }
		};
	})();

	adapters.contextMenu = ContextMenu;

	// =========================================================================
	// Fuzzy Search
	// =========================================================================

	var Fuzzy = (function() {
		var DEFAULTS = {
			threshold: 0.3,          // Minimum score (0-1) to be considered a match
			caseSensitive: false,    // Case-sensitive matching
			tokenize: false,         // Split query into space-separated tokens
			matchAllTokens: false    // Require all tokens to match (when tokenize=true)
		};

		/**
		 * Score a query against a text: sequential character matching with gap penalties
		 * @param {string} query
		 * @param {string} text
		 * @param {Object} [options]
		 * @returns {Object|null} { score, matches } or null if no match
		 */
		function fuzzyMatch(query, text, options) {
			var opts = Object.assign({}, DEFAULTS, options);

			if (!query || !text) return null;
			if (typeof query !== 'string' || typeof text !== 'string') return null;

			var q = opts.caseSensitive ? query : query.toLowerCase();
			var t = opts.caseSensitive ? text : text.toLowerCase();

			var queryLen = q.length;
			var textLen = t.length;
			var matches = [];
			var i;

			if (queryLen === 0) return { score: 1, matches: [] };
			if (queryLen > textLen) return null;

			// Exact match - highest score
			if (q === t) {
				for (i = 0; i < textLen; i++) {
					matches.push([i, i]);
				}
				return { score: 1, matches: matches };
			}

			// Substring match - high score
			var substringIndex = t.indexOf(q);
			if (substringIndex !== -1) {
				for (i = 0; i < queryLen; i++) {
					matches.push([substringIndex + i, substringIndex + i]);
				}
				// Score based on position (earlier = better) and coverage
				var startBonus = 1 - (substringIndex / textLen) * 0.2;
				var coverageBonus = queryLen / textLen;
				return {
					score: Math.min(0.95, 0.7 + (startBonus * 0.15) + (coverageBonus * 0.1)),
					matches: matches
				};
			}

			// Fuzzy matching - sequential character search
			var queryIndex = 0;
			var lastMatchIndex = -1;
			var totalGap = 0;
			var consecutiveMatches = 0;
			var maxConsecutive = 0;
			var firstMatchIndex = -1;

			for (var textIndex = 0; textIndex < textLen && queryIndex < queryLen; textIndex++) {
				if (t.charAt(textIndex) === q.charAt(queryIndex)) {
					matches.push([textIndex, textIndex]);

					if (firstMatchIndex === -1) {
						firstMatchIndex = textIndex;
					}

					if (lastMatchIndex !== -1) {
						var gap = textIndex - lastMatchIndex - 1;
						totalGap += gap;

						if (gap === 0) {
							consecutiveMatches++;
							maxConsecutive = Math.max(maxConsecutive, consecutiveMatches);
						} else {
							consecutiveMatches = 1;
						}
					} else {
						consecutiveMatches = 1;
					}

					lastMatchIndex = textIndex;
					queryIndex++;
				}
			}

			// All query characters must be found
			if (queryIndex < queryLen) {
				return null;
			}

			var matchRatio = queryLen / textLen;
			var gapPenalty = textLen > 0 ? totalGap / textLen : 0;
			var consecutiveBonus = queryLen > 0 ? maxConsecutive / queryLen : 0;
			var positionBonus = textLen > 0 ? 1 - (firstMatchIndex / textLen) * 0.3 : 1;

			var score = (
				matchRatio * 0.25 +
				(1 - Math.min(gapPenalty, 1)) * 0.35 +
				consecutiveBonus * 0.25 +
				positionBonus * 0.15
			);

			return {
				score: Math.max(0, Math.min(1, score)),
				matches: matches
			};
		}

		/**
		 * Match a query of space-separated words
		 * @param {string} query
		 * @param {string} text
		 * @param {Object} [options]
		 * @returns {Object|null}
		 */
		function tokenMatch(query, text, options) {
			var opts = Object.assign({}, DEFAULTS, options);
			var tokens = query.trim().split(/\s+/).filter(function(t) { return t.length > 0; });
			var i;

			if (tokens.length === 0) return { score: 1, matches: [] };
			if (tokens.length === 1) return fuzzyMatch(query.trim(), text, opts);

			var allMatches = [];
			var totalScore = 0;
			var matchedTokens = 0;

			for (i = 0; i < tokens.length; i++) {
				var result = fuzzyMatch(tokens[i], text, opts);
				if (result) {
					matchedTokens++;
					totalScore += result.score;
					allMatches = allMatches.concat(result.matches);
				} else if (opts.matchAllTokens) {
					return null;
				}
			}

			if (matchedTokens === 0) return null;

			// Sort and dedupe overlapping matches
			allMatches.sort(function(a, b) { return a[0] - b[0]; });
			var deduped = [];
			var lastEnd = -1;
			for (i = 0; i < allMatches.length; i++) {
				if (allMatches[i][0] > lastEnd) {
					deduped.push(allMatches[i]);
					lastEnd = allMatches[i][1];
				}
			}

			return {
				score: totalScore / tokens.length,
				matches: deduped,
				tokenMatches: matchedTokens,
				tokenCount: tokens.length
			};
		}

		function nested(obj, key) {
			if (!obj || !key) return undefined;
			var parts = key.split('.');
			var value = obj;
			for (var i = 0; i < parts.length; i++) {
				if (value === null || value === undefined) return undefined;
				value = value[parts[i]];
			}
			return value;
		}

		/**
		 * Search an array of strings or objects, best match first
		 * @param {string} query
		 * @param {Array} items
		 * @param {Object} [options]
		 * @param {Array<string>} [options.keys] - Object keys to search, dotted paths allowed
		 * @param {number} [options.threshold] - Minimum score (0-1)
		 * @param {number} [options.limit] - Maximum results
		 * @param {Function} [options.getText] - function(item) returning the text to search
		 * @returns {Array} [{ item, index, score, matches, key }]
		 */
		function search(query, items, options) {
			var opts = Object.assign({}, DEFAULTS, {
				keys: null,
				limit: Infinity,
				getText: null
			}, options);

			if (!query || !items || !items.length) {
				return [];
			}

			query = String(query).trim();
			if (!query) return [];

			var results = [];
			var matchFn = opts.tokenize ? tokenMatch : fuzzyMatch;

			function consider(value, key, weight, best) {
				var result = matchFn(query, value, opts);
				if (!result || result.score < opts.threshold) { return best; }
				result.score *= weight;
				if (!best || result.score > best.match.score) {
					return { match: result, key: key };
				}
				return best;
			}

			for (var i = 0; i < items.length; i++) {
				var item = items[i];
				var best = null;

				if (opts.getText) {
					var extracted = opts.getText(item);
					if (extracted) { best = consider(String(extracted), null, 1, best); }
				} else if (opts.keys && typeof item === 'object' && item !== null) {
					for (var k = 0; k < opts.keys.length; k++) {
						var key = opts.keys[k];
						var value = nested(item, key);

						if (typeof value === 'string') {
							best = consider(value, key, 1, best);
						} else if (Array.isArray(value)) {
							// an array of strings (keywords, tags) scores a little under a plain field
							for (var j = 0; j < value.length; j++) {
								if (typeof value[j] === 'string') {
									best = consider(value[j], key + '[' + j + ']', 0.9, best);
								}
							}
						}
					}
				} else if (typeof item === 'string') {
					best = consider(item, null, 1, best);
				}

				if (best) {
					results.push({
						item: item,
						index: i,
						score: best.match.score,
						matches: best.match.matches,
						key: best.key
					});
				}
			}

			// Best first, and the order given among equals
			results.sort(function(a, b) {
				return (b.score - a.score) || (a.index - b.index);
			});

			if (opts.limit < results.length) {
				results = results.slice(0, opts.limit);
			}

			return results;
		}

		/**
		 * Match a query as one unbroken run of the text
		 * @param {string} query
		 * @param {string} text
		 * @param {Object} [options]
		 * @returns {Object|null} { score, matches } or null
		 */
		function substringMatch(query, text, options) {
			var opts = Object.assign({}, DEFAULTS, options);

			if (!query || !text) return null;

			var q = opts.caseSensitive ? query : query.toLowerCase();
			var t = opts.caseSensitive ? text : text.toLowerCase();

			var index = t.indexOf(q);
			if (index === -1) return null;

			var matches = [];
			for (var i = 0; i < q.length; i++) {
				matches.push([index + i, index + i]);
			}

			// Score based on position and coverage
			var positionScore = 1 - (index / text.length) * 0.3;
			var coverageScore = query.length / text.length;

			return {
				score: Math.min(1, positionScore * 0.7 + coverageScore * 0.3),
				matches: matches
			};
		}

		/**
		 * A matcher with options of its own, each call free to override them
		 * @param {Object} [options]
		 * @returns {{ match: Function, search: Function, substring: Function, tokenMatch: Function, getOptions: Function }}
		 */
		function create(options) {
			var held = Object.assign({}, DEFAULTS, options);
			return {
				match: function(query, text, opts) {
					return fuzzyMatch(query, text, Object.assign({}, held, opts));
				},
				search: function(query, items, opts) {
					return search(query, items, Object.assign({}, held, opts));
				},
				substring: function(query, text, opts) {
					return substringMatch(query, text, Object.assign({}, held, opts));
				},
				tokenMatch: function(query, text, opts) {
					return tokenMatch(query, text, Object.assign({}, held, opts));
				},
				getOptions: function() {
					return Object.assign({}, held);
				}
			};
		}

		return {
			create: create,
			match: function(query, text, options) { return fuzzyMatch(query, text, options); },
			substring: function(query, text, options) { return substringMatch(query, text, options); },
			tokenMatch: tokenMatch,
			search: search,
			DEFAULTS: DEFAULTS
		};
	})();

	// =========================================================================
	// Renderers
	// =========================================================================

	// A column asks for one by name with `type`, or by hand:
	//     { data: 'price', render: Tabla.renderers.currency({ currency: 'EUR' }) }
	// Each is a function of options that returns function(data, type, row). Add one
	// by assigning it: Tabla.renderers.rating = function(options) { ... }.

	var Renderers = (function() {
		function empty(options) {
			return options.emptyValue !== undefined ? options.emptyValue : '-';
		}

		function isBlank(data) {
			return data === null || data === undefined || data === '';
		}

		function toDate(data) {
			if (data instanceof Date) { return isNaN(data.getTime()) ? null : data; }
			var parsed = new Date(typeof data === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data) ? data + 'T00:00:00' : data);
			return isNaN(parsed.getTime()) ? null : parsed;
		}

		function dateRenderer(defaults) {
			return function(options) {
				options = options || {};
				var format = options.format || defaults;
				return function(data, type) {
					if (type !== 'display') { return data; }
					if (isBlank(data)) { return empty(options); }
					var date = toDate(data);
					if (!date) { return escapeHtml(data); }
					var shown;
					try {
						shown = new Intl.DateTimeFormat(options.locale || localeCode(), format).format(date);
					} catch (e) {
						shown = date.toLocaleString();
					}
					return '<time datetime="' + escapeHtml(date.toISOString()) + '">' + escapeHtml(shown) + '</time>';
				};
			};
		}

		return {
			/**
			 * Plain text, escaped
			 * @param {Object} [options] - { bold, className, prefix, suffix, emptyValue }
			 */
			text: function(options) {
				options = options || {};
				return function(data, type) {
					if (type !== 'display') { return data; }
					if (isBlank(data)) { return empty(options); }
					var shown = escapeHtml(options.prefix || '') + escapeHtml(data) + escapeHtml(options.suffix || '');
					if (options.bold) { shown = '<strong>' + shown + '</strong>'; }
					if (options.className) { shown = '<span class="' + escapeHtml(options.className) + '">' + shown + '</span>'; }
					return shown;
				};
			},

			bold: function(options) {
				return this.text(Object.assign({}, options, { bold: true }));
			},

			/**
			 * A number in the active locale
			 * @param {Object} [options] - { decimals, emptyValue, locale }
			 */
			number: function(options) {
				options = options || {};
				return function(data, type) {
					if (type !== 'display') { return data; }
					if (isBlank(data) || isNaN(Number(data))) { return isBlank(data) ? empty(options) : escapeHtml(data); }
					var format = {};
					if (typeof options.decimals === 'number') {
						format.minimumFractionDigits = options.decimals;
						format.maximumFractionDigits = options.decimals;
					}
					return escapeHtml(Number(data).toLocaleString(options.locale || localeCode(), format));
				};
			},

			/**
			 * Money
			 * @param {Object|string} [options] - { currency: 'USD', decimals, emptyValue, locale }, or the currency code
			 */
			currency: function(options) {
				options = typeof options === 'string' ? { currency: options } : (options || {});
				return function(data, type) {
					if (type !== 'display') { return data; }
					if (isBlank(data) || isNaN(Number(data))) { return isBlank(data) ? empty(options) : escapeHtml(data); }
					var format = { style: 'currency', currency: options.currency || 'USD' };
					if (typeof options.decimals === 'number') {
						format.minimumFractionDigits = options.decimals;
						format.maximumFractionDigits = options.decimals;
					}
					try {
						return escapeHtml(Number(data).toLocaleString(options.locale || localeCode(), format));
					} catch (e) {
						return escapeHtml(Number(data).toFixed(2) + ' ' + format.currency);
					}
				};
			},

			/**
			 * A percentage. 12.5 reads "12.5%", or 0.125 does with { ratio: true }
			 * @param {Object} [options] - { decimals, ratio, emptyValue, locale }
			 */
			percent: function(options) {
				options = options || {};
				return function(data, type) {
					if (type !== 'display') { return data; }
					if (isBlank(data) || isNaN(Number(data))) { return isBlank(data) ? empty(options) : escapeHtml(data); }
					var decimals = typeof options.decimals === 'number' ? options.decimals : 1;
					var value = options.ratio ? Number(data) : Number(data) / 100;
					return escapeHtml(value.toLocaleString(options.locale || localeCode(), {
						style: 'percent',
						minimumFractionDigits: 0,
						maximumFractionDigits: decimals
					}));
				};
			},

			date: dateRenderer({ year: 'numeric', month: 'short', day: 'numeric' }),

			dateOnly: dateRenderer({ year: 'numeric', month: 'short', day: 'numeric' }),

			datetime: dateRenderer({ year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),

			/**
			 * A true or false value as a word
			 * @param {Object} [options] - { yes, no, emptyValue }
			 */
			boolean: function(options) {
				options = options || {};
				return function(data, type) {
					if (type !== 'display') { return data; }
					if (isBlank(data)) { return empty(options); }
					var on = data === true || data === 1 || data === '1' || data === 'true' || data === 'yes';
					var word = on
						? (options.yes !== undefined ? options.yes : translate('common.yes', 'Yes'))
						: (options.no !== undefined ? options.no : translate('common.no', 'No'));
					return '<span class="tabla-bool tabla-bool-' + (on ? 'yes' : 'no') + '">' + escapeHtml(word) + '</span>';
				};
			},

			yesNo: function(options) {
				return this.boolean(options);
			},

			/**
			 * A value as a coloured label
			 * @param {Object} map - value -> { label, tone }, tone one of neutral, info, success, warning, danger
			 * @param {Object} [options] - { emptyValue }
			 */
			badgeMap: function(map, options) {
				map = map || {};
				options = options || {};
				return function(data, type) {
					if (type !== 'display') { return data; }
					if (isBlank(data)) { return empty(options); }
					var entry = own(map, data) ? map[data] : null;
					var label = entry && entry.label !== undefined ? entry.label : data;
					var tone = entry && entry.tone ? entry.tone : 'neutral';
					return '<span class="tabla-badge tabla-badge-' + escapeHtml(tone) + '">' + escapeHtml(label) + '</span>';
				};
			},

			/**
			 * Text cut to a length, the whole of it in the title
			 * @param {Object|number} [options] - { length: 50 }, or the length
			 */
			truncate: function(options) {
				options = typeof options === 'number' ? { length: options } : (options || {});
				var max = options.length || 50;
				return function(data, type) {
					if (type !== 'display') { return data; }
					if (isBlank(data)) { return empty(options); }
					var whole = String(data);
					if (whole.length <= max) { return escapeHtml(whole); }
					return '<span title="' + escapeHtml(whole) + '">' + escapeHtml(whole.slice(0, max)) + '&hellip;</span>';
				};
			},

			/**
			 * A link
			 * @param {Object} [options] - { href: function(data, row) or a string with {value}, target, emptyValue }
			 */
			link: function(options) {
				options = options || {};
				return function(data, type, row) {
					if (type !== 'display') { return data; }
					if (isBlank(data)) { return empty(options); }
					var href = typeof options.href === 'function'
						? options.href(data, row)
						: (options.href ? String(options.href).replace(/\{value\}/g, encodeURIComponent(data)) : String(data));
					if (!/^(https?:|mailto:|tel:|\/|#|\.)/i.test(href)) { return escapeHtml(data); }
					return '<a href="' + escapeHtml(href) + '"' + (options.target ? ' target="' + escapeHtml(options.target) + '" rel="noopener"' : '') + '>' + escapeHtml(data) + '</a>';
				};
			}
		};
	})();

	// =========================================================================
	// Default Configuration
	// =========================================================================

	var DEFAULTS = {
		// Data source
		data: null,                          // Array of row data
		ajax: null,                          // AJAX config: { url, method, data, dataSrc }
		ajaxUrl: null,                       // Simple URL string (alternative to ajax object)
		rowId: 'id',                         // A row's identity: its key, or a function of the row
		tableName: null,                     // Table name for auto-detecting data key
		dataSrc: null,                       // Function to extract data from response
		extraAjaxData: null,                 // Extra data to send with AJAX requests
		updateStats: null,                   // Callback to update stats from response

		// Columns
		columns: [],                         // Column definitions

		// Paging
		paging: true,                        // Enable pagination
		pagingType: 'pages',                 // 'pages' | 'simple' | 'loadmore' | 'cursor' (Pager;
		                                     // 'cursor': serverSide only - sends ?cursor=, reads next_cursor)
		pageLength: 25,                      // Rows per page
		// lengthMenu: [[10, 25, 50, 100, -1], [10, 25, 50, 100, 'All']], 'All' translated (below)
		lengthChange: true,                  // Allow length change

		// Searching
		searching: true,                     // Enable search
		searchDelay: 300,                    // Debounce delay (ms)

		// Ordering
		ordering: true,                      // Enable sorting
		order: [[0, 'asc']],                 // Initial sort: [[colIndex, 'asc'|'desc']]
		multiSort: false,                    // Allow multi-column sort

		// Server-side
		serverSide: false,                   // Server-side processing
		processing: true,                    // Show processing indicator
		deferLoading: null,                  // Pre-set total count

		// Selection
		select: false,                       // false | 'single' | 'multi' | 'os'
		selectAllCheckbox: false,            // Add select-all checkbox

		// Features
		enableColvis: false,                 // Column visibility toggle
		enableExport: false,                 // Export buttons
		enableImport: false,                 // Import button
		buttons: [],                         // Custom button configs

		// Responsive
		responsive: true,                    // Enable responsive mode
		breakpoints: {
			sm: 576,
			md: 768,
			lg: 992,
			xl: 1200
		},

		// Appearance
		scrollX: false,                      // Horizontal scroll
		scrollY: null,                       // Vertical scroll (height)
		autoWidth: true,                     // Auto-calculate widths
		fixedHeader: true,                   // Sticky header (default: on)
		striped: true,                       // Zebra striping
		hover: true,                         // Hover effect
		bordered: true,                      // Cell borders
		compact: false,                      // Compact mode
		// emptyMessage: empty state message, translated (below)

		// Conditional Formatting
		conditionalFormatting: {
			enabled: false,                  // Enable conditional formatting
			rules: [],                       // Formatting rules array
			onRuleApplied: null              // Callback when rule applied
		},

		// State
		stateSave: false,                    // Persist state
		stateKey: null,                      // Storage key
		stateDuration: 7200,                 // State TTL (seconds)

		// Accessibility
		// ariaLabel: translated (below)
		// infoTemplate: 'Showing {start} to {end} of {total} entries', translated (below)

		// Callbacks
		initComplete: null,                  // function(table)
		drawCallback: null,                  // function(table)
		rowCallback: null,                   // function(row, data, index)
		createdRow: null,                    // function(row, data, dataIndex)
		headerCallback: null,                // function(thead, data, start, end, display)
		footerCallback: null,                // function(tfoot, data, start, end, display)

		// Events (handled via callbacks or Bus)
		onSelect: null,                      // function(selectedData, table)
		onDeselect: null,                    // function(deselectedData, table)
		onOrder: null,                       // function(order, table)
		onPage: null,                        // function(page, table)
		onSearch: null,                      // function(query, table)
		onExportCSV: null,                   // function(query, table)
		onExportExcel: null,                 // function(query, table)
		onImport: null,                      // function()
		onError: null,                       // function(error, table)

		// Debug
		debug: false                         // Console logging
	};

	// Texts in the active language, read when a table is created, until an app sets its own
	lazyText(DEFAULTS, {
		lengthMenu: function() { return [[10, 25, 50, 100, -1], [10, 25, 50, 100, translate('table.all', 'All')]]; },
		emptyMessage: function() { return translate('table.empty', 'No data available'); },
		ariaLabel: function() { return translate('table.label', 'Data table'); },
		infoTemplate: function() { return translate('table.info', 'Showing {start} to {end} of {total} entries'); }
	});

	var COLUMN_DEFAULTS = {
		data: null,                          // Data property name or index
		title: '',                           // Column header text
		name: null,                          // Column identifier
		className: '',                       // CSS class for cells
		orderable: true,                     // Allow sorting
		searchable: true,                    // Include in search
		visible: true,                       // Column visibility
		width: null,                         // Column width
		type: 'string',                      // Data type: string, num, date, html
		render: null,                        // Custom render function
		defaultContent: '',                  // Default if data is null
		responsivePriority: undefined,       // Lower = keep visible longer (undefined = always show)
		cellType: 'td',                      // 'td' or 'th'
		contentPadding: '',                  // Additional padding content
		createdCell: null                    // function(cell, cellData, rowData, rowIndex, colIndex)
	};

	// =========================================================================
	// Table Module
	// =========================================================================

	/**
	 * The first argument that is a count (a number, or a numeric string), else null
	 * @returns {number|null}
	 */
	function firstCount() {
		for (var i = 0; i < arguments.length; i++) {
			var v = arguments[i];
			if (v !== null && v !== undefined && v !== '' && !isNaN(Number(v))) {
				return Number(v);
			}
		}
		return null;
	}

	var _instances = createInstanceRegistry('Table');

	var Table = {};

	Table._idCounter = 0;

	// =========================================================================
	// TableInstance Constructor
	// =========================================================================

	function TableInstance(container, config) {
		var self = this;

		// Container element
		this.container = container;

		// Generate unique ID
		this.id = 'tabla-' + (++Table._idCounter);

		// Merge configuration
		this.config = this._mergeConfig(config || {});

		// The table keeps its own copy of each column definition: showing, hiding and
		// resizing write to the copy, never to the objects the page passed in
		this.config.columns = (this.config.columns || []).map(function(col) {
			return col && typeof col === 'object' ? Object.assign({}, col) : col;
		});

		if (this.config.debug) {
			console.log('[Tabla] TableInstance created with config:', this.config);
			console.log('[Tabla] serverSide:', this.config.serverSide, 'ajaxUrl:', this.config.ajaxUrl);
		}

		// Validate configuration
		this._validateConfig();

		// Initialize state
		this.data = [];
		this.displayData = [];
		this.totalRecords = 0;
		this.filteredRecords = 0;
		this.currentPage = 1;
		this.sortOrder = [];
		this.searchQuery = '';
		this.selectedRows = new Set();
		this.selectedIds = new Set();        // Track selected row IDs
		this.lastSelectedIndex = -1;         // Track last selected row for range selection
		this.columns = [];
		this.isLoading = false;
		this.isDestroyed = false;
		this.searchTimeout = null;
		this.currentBreakpoint = null;
		this._drawCounter = 0;               // Request counter for server-side (sent as params.draw).
		                                     // Not this.draw: that hid the draw() method
		this._abort = null;                  // AbortController of the request in flight
		this.pager = null;                   // Pager instance (see _initPager)
		this._cursor = null;                 // cursor mode: the cursor of the page shown
		this._pagerNav = null;               // the pager's move the next load completes (Load more, cursor)
		this._lastPageData = [];             // the rows drawn by the last _renderData()
		this._totalKnown = true;             // false when a cursor-mode response gave no total
		this._formattingRules = [];          // Conditional formatting rules
		this._formattingCache = new Map();   // Cache for min/max calculations

		// DOM references
		this.wrapper = null;
		this.toolbar = null;
		this.tableEl = null;
		this.thead = null;
		this.tbody = null;
		this.tfoot = null;
		this.info = null;
		this.pagination = null;
		this.processingOverlay = null;

		// Bound event handlers (for proper removal)
		this._onResize = this._handleResize.bind(this);
		this._onSort = this._handleSort.bind(this);
		this._onClick = this._handleClick.bind(this);
		this._onKeyDown = this._handleKeyDown.bind(this);
		this._onHeaderKeyDown = this._handleHeaderKeydown.bind(this);

		// Cleanup functions for proper memory management
		this._cleanups = [];
		this._keyboardUnregisters = [];

		// Initialize
		this._init();
	}

	// =========================================================================
	// Configuration Methods
	// =========================================================================

	/**
	 * Deep merge user config with defaults
	 */
	TableInstance.prototype._mergeConfig = function(userConfig) {
		var merged = {};
		var key;

		// Copy defaults
		for (key in DEFAULTS) {
			if (DEFAULTS.hasOwnProperty(key)) {
				merged[key] = DEFAULTS[key];
			}
		}

		// Override with user config
		for (key in userConfig) {
			if (userConfig.hasOwnProperty(key)) {
				// Deep merge for objects (except arrays and functions)
				if (merged[key] !== null && 
					typeof merged[key] === 'object' && 
					!Array.isArray(merged[key]) &&
					typeof userConfig[key] === 'object' &&
					!Array.isArray(userConfig[key]) &&
					typeof userConfig[key] !== 'function') {
					merged[key] = this._mergeConfig.call(
						{ _mergeConfig: this._mergeConfig },
						Object.assign({}, merged[key], userConfig[key])
					);
				} else {
					merged[key] = userConfig[key];
				}
			}
		}

		return merged;
	};

	/**
	 * Validate configuration and warn about issues
	 */
	TableInstance.prototype._validateConfig = function() {
		var config = this.config;

		// Must have columns
		if (!config.columns || !config.columns.length) {
			logWarn('[Tabla] No columns defined');
		}

		// Must have data source
		if (!config.data && !config.ajax) {
			if (this.config.debug) {
				logWarn('[Tabla] No data source (data or ajax)');
			}
		}

		// Server-side requires ajax, and ajaxUrl is its short form
		if (config.serverSide && !config.ajax && config.ajaxUrl) {
			config.ajax = { url: config.ajaxUrl };
		}
		if (config.serverSide && !config.ajax) {
			logWarn('[Tabla] serverSide requires ajax config');
			config.serverSide = false;
		}

		// Selection mode validation and normalization
		// Support both 'select' and 'selectable' config keys
		if (this.config.debug) {
			console.log('[Tabla] Before normalization - select:', config.select, 'selectable:', config.selectable);
		}
		if (config.select && !config.selectable) {
			config.selectable = config.select;
		}
		// true is the plain yes: one row at a time
		if (config.selectable === true) {
			config.selectable = 'single';
		}
		if (!config.selectable) {
			config.selectable = 'none';
		}
		if (!['none', 'single', 'multi', 'os'].includes(config.selectable)) {
			logWarn('[Tabla] Invalid select mode:', config.selectable);
			config.selectable = 'none';
		}
		if (this.config.debug) {
			console.log('[Tabla] After normalization - selectable:', config.selectable);
		}
	};

	// =========================================================================
	// Initialization
	// =========================================================================

	/**
	 * Initialize the table instance
	 */
	TableInstance.prototype._init = function() {
		if (this.config.debug) {
			console.log('[Tabla] Initializing:', this.id);
		}

		// Process column definitions
		this._processColumns();

		// Add responsive control column for expand/collapse
		this._addResponsiveControlColumn();

		// Add checkbox column for multi-selection
		this._addCheckboxColumn();

		// Initialize sort order
		this._initializeSort();

		// Create DOM structure
		this._createDOM();

		// Bind events
		this._bindEvents();

		// Determine initial breakpoint
		this._determineBreakpoint();

		// Initialize conditional formatting
		this._initConditionalFormatting();

		// Initialize context menu
		this._initContextMenu();

		// Initialize filters
		this._initFilters();

		// Initialize advanced filter
		this._initAdvancedFilter();

		// Initialize column profiles
		this._initColumnProfiles();

		// Initialize aggregations
		this._initAggregations();

		// Initialize live binding
		this._initLiveBinding();

		// Initialize buttons
		this._initButtons();

		// Initialize animations
		this._initAnimations();

		// Initialize WebSocket
		this._initWebSocket();

		// Initialize accessibility
		this._initAccessibility();

		// Apply initial sort indicators
		this._updateSortIndicators();

		// Register instance
		var containerId = this.container.id || this.id;
		_instances.register(containerId, this);

		// Load initial data
		if (this.config.data) {
			this._setClientData(this.config.data);
		}
		this._loadData();

		// Callback
		if (typeof this.config.initComplete === 'function') {
			this.config.initComplete(this);
		}

		// Emit event
		if (Bus) {
			Bus.emit('tabla:init', { table: this, id: this.id });
		}
	};

	/**
	 * Process column definitions
	 */
	TableInstance.prototype._processColumns = function() {
		var self = this;

		this.columns = this.config.columns.map(function(col, index) {
			var processed = {};
			var key;

			// Copy column defaults
			for (key in COLUMN_DEFAULTS) {
				if (COLUMN_DEFAULTS.hasOwnProperty(key)) {
					processed[key] = COLUMN_DEFAULTS[key];
				}
			}

			// Override with column config
			for (key in col) {
				if (col.hasOwnProperty(key)) {
					processed[key] = col[key];
				}
			}

			// Ensure required properties
			processed.index = index;
			processed.name = processed.name || processed.data || ('col' + index);

			return processed;
		});
	};

	/**
	 * Initialize sort order from config
	 */
	TableInstance.prototype._initializeSort = function() {
		var self = this;

		if (this.config.order && this.config.order.length > 0) {
			this.sortOrder = this.config.order.map(function(item) {
				return {
					column: item[0],
					dir: item[1] || 'asc'
				};
			});
		}
	};

	// =========================================================================
	// DOM Creation
	// =========================================================================

	/**
	 * Create the complete DOM structure
	 */
	TableInstance.prototype._createDOM = function() {
		var self = this;

		// Create wrapper structure
		this.wrapper = D.div()
			.classAdd('tabla-wrapper')
			.attr('id', this.id);

		// Add appearance classes
		if (this.config.striped) {
			this.wrapper.classAdd('tabla-striped');
		}
		if (this.config.hover) {
			this.wrapper.classAdd('tabla-hover');
		}
		if (this.config.bordered) {
			this.wrapper.classAdd('tabla-bordered');
		}
		if (this.config.compact) {
			this.wrapper.classAdd('tabla-compact');
		}

		// Toolbar (search, buttons, length menu)
		this.toolbar = this._createToolbar();
		this.toolbar.appendTo(this.wrapper);

		// Table container (for horizontal scroll and fixed header)
		var tableContainer = D.div()
			.classAdd('tabla-container')
			.attr('tabindex', '-1');  // Prevent scroll container from stealing focus
		
		this.tableContainer = tableContainer;  // Store reference

		if (this.config.scrollX) {
			tableContainer.classAdd('tabla-scroll-x');
		}
		
		// Responsive mode: disable horizontal scroll so columns hide instead
		if (this.config.responsive && !this.config.scrollX) {
			tableContainer.classAdd('tabla-responsive-mode');
		}
		
		// Fixed header: create scrollable container with default max-height
		// scrollY overrides the default height
		if (this.config.fixedHeader || this.config.scrollY) {
			var maxHeight = this.config.scrollY || '60vh';
			tableContainer.classAdd('tabla-scroll-body');
			tableContainer.style({ maxHeight: maxHeight, overflowY: 'auto' });
		}

		tableContainer.appendTo(this.wrapper);

		// Create table element
		this.tableEl = D.create('table')
			.classAdd('tabla')
			.attr('role', 'grid')
			.attr('aria-label', this.config.ariaLabel)
			.attr('tabindex', '0')
			.appendTo(tableContainer);

		// Apply fixed header class for sticky headers
		if (this.config.fixedHeader) {
			this.tableEl.classAdd('tabla-fixed-header');
		}

		// Create thead
		this.thead = D.create('thead').appendTo(this.tableEl);
		this._createHeader();

		// Create tbody
		this.tbody = D.create('tbody').appendTo(this.tableEl);

		// Footer section (pagination, info)
		var footer = D.div()
			.classAdd('tabla-footer')
			.appendTo(this.wrapper);

		// Info
		this.info = D.div()
			.classAdd('tabla-info')
			.attr('role', 'status')
			.attr('aria-live', 'polite')
			.appendTo(footer);

		// Context menu hint (shown when context menu is enabled)
		if (this.config.contextMenu && this.config.contextMenu.enabled) {
			this.contextMenuHint = D.div()
				.classAdd('tabla-context-hint')
				.attr('title', translate('table.contextHintTitle', 'Right-click on a row or press Shift+F10 to access actions'))
				.attr('data-tap-label', translate('table.tapHold', 'Tap & hold'))
				.html(iconHtml('pointer') + ' <span></span> <kbd>Shift+F10</kbd>')
				.appendTo(footer);
			this.contextMenuHint.one('span').text(translate('table.contextHint', 'Right-click for options'));
		}

		// Pagination: the wrapper keeps its class (page styles find it); Pager draws
		// the controls inside it
		this.pagination = D.div()
			.classAdd('tabla-pagination')
			.appendTo(footer);
		this._initPager();

		// Processing overlay
		this.processingOverlay = D.div()
			.classAdd('tabla-processing')
			.style({ display: 'none' })
			.appendTo(this.wrapper);

		D.div()
			.classAdd('tabla-spinner')
			.appendTo(this.processingOverlay);

		// Append wrapper to container
		if (this.container.tagName === 'TABLE') {
			var parent = this.container.parentNode;
			parent.replaceChild(this.wrapper.el, this.container);
		} else {
			this.container.appendChild(this.wrapper.el);
		}
	};

	/**
	 * Create toolbar with search, buttons, length menu
	 */
	TableInstance.prototype._createToolbar = function() {
		var self = this;

		var toolbar = D.div().classAdd('tabla-toolbar');

		// Left side: buttons
		var leftGroup = D.div()
			.classAdd('tabla-toolbar-left')
			.appendTo(toolbar);

		this._createButtons(leftGroup);

		// Right side: length menu + search
		var rightGroup = D.div()
			.classAdd('tabla-toolbar-right')
			.appendTo(toolbar);

		// Length menu
		if (this.config.paging && this.config.lengthChange) {
			this._createLengthMenu(rightGroup);
		}

		// Search
		if (this.config.searching) {
			this._createSearch(rightGroup);
		}

		return toolbar;
	};

	/**
	 * Create column headers
	 */
	TableInstance.prototype._createHeader = function() {
		var self = this;

		var headerRow = D.create('tr').appendTo(this.thead);
		this._headerRow = headerRow.el;  // Store reference for responsive updates

		this.columns.forEach(function(col, index) {
			var th = D.create('th')
				.classAdd('tabla-th')
				.attr('data-column-index', index)
				.attr('scope', 'col');

			// Add column class
			if (col.className) {
				th.classAdd(col.className);
			}
			
			// Add control header class for responsive control column
			if (col.name === '_control') {
				th.classAdd('tabla-control-header');
			}

			// Set width
			if (col.width) {
				th.style({ width: col.width });
			}

			// Title - use headerRender if provided, otherwise use title
			var titleSpan = D.span()
				.classAdd('tabla-header-title');
			
			if (typeof col.headerRender === 'function') {
				var headerContent = col.headerRender();
				if (typeof headerContent === 'string') {
					titleSpan.html(headerContent);
				} else {
					titleSpan.text(col.title || col.data || '');
				}
			} else {
				titleSpan.text(col.title || col.data || '');
			}
			titleSpan.appendTo(th);

			// Sort indicator (if orderable)
			if (col.orderable && self.config.ordering) {
				th.classAdd('tabla-sortable')
					.attr('tabindex', '0')
					.attr('role', 'columnheader')
					.attr('aria-sort', 'none');

				D.span()
					.classAdd('tabla-sort-icon')
					.appendTo(th);
			}

			// Visibility
			if (!col.visible) {
				th.classAdd('tabla-hidden');
			}

			th.appendTo(headerRow);
		});
	};

	/**
	 * Create length menu dropdown
	 */
	TableInstance.prototype._createLengthMenu = function(container) {
		var self = this;

		var lengthWrapper = D.div()
			.classAdd('tabla-length')
			.appendTo(container);

		// "Show {select} entries": the select sits where the message puts it
		var lengthText = translate('table.lengthMenu', 'Show {select} entries').split('{select}');
		D.create('label')
			.attr('for', this.id + '-length')
			.text(lengthText[0])
			.appendTo(lengthWrapper);

		var select = D.create('select')
			.classAdd('tabla-length-select', 'tabla-select')
			.attr('id', this.id + '-length')
			.attr('aria-label', translate('table.perPage', 'Entries per page'))
			.appendTo(lengthWrapper);

		var values = this.config.lengthMenu[0];
		var labels = this.config.lengthMenu[1] || values;

		for (var i = 0; i < values.length; i++) {
			var val = values[i];
			var opt = D.create('option')
				.attr('value', val)
				.text(labels[i])
				.appendTo(select);

			if (val === self.config.pageLength) {
				opt.attr('selected', 'selected');
			}
		}

		D.create('span')
			.text(lengthText[1] || '')
			.appendTo(lengthWrapper);

		// The page's combo box draws the select when one is handed over
		if (adapters.comboBox) {
			adapters.comboBox.init(select.el, {
				searchable: false,
				clearable: false,
				width: '80px'
			});
		}

		// Event handler
		var changeHandler = function(e) {
			var newLength = parseInt(e.target.value, 10);
			if (newLength === self.config.pageLength) return;
			self._setPageLength(newLength);

			if (Announce) {
				Announce.polite(translate('table.showingPerPage', 'Showing {count} entries per page', { count: newLength }));
			}
		};
		select.on('change', changeHandler);
		this._cleanups.push(function() {
			select.off('change', changeHandler);
		});
	};

	/**
	 * Create search input
	 */
	TableInstance.prototype._createSearch = function(container) {
		var self = this;

		var searchWrapper = D.div()
			.classAdd('tabla-search')
			.appendTo(container);

		// Search icon
		D.create('span')
			.classAdd('tabla-search-icon')
			.html(iconHtml('search'))
			.appendTo(searchWrapper);

		// Search input
		this.searchInput = D.create('input')
			.classAdd('tabla-search-input', 'tabla-input')
			.attr('type', 'search')
			.attr('placeholder', translate('common.searchPlaceholder', 'Search...'))
			.attr('aria-label', translate('table.search', 'Search table'))
			.attr('autocomplete', 'off')
			.appendTo(searchWrapper);

		// Clear button
		this.searchClear = D.create('button')
			.classAdd('tabla-search-clear')
			.attr('type', 'button')
			.attr('aria-label', translate('common.clearSearch', 'Clear search'))
			.html(iconHtml('times'))
			.style({ display: 'none' })
			.appendTo(searchWrapper);

		// Debounced search handler
		var inputHandler = function(e) {
			var query = e.target.value;
			self._handleSearchInput(query);
		};
		this.searchInput.on('input', inputHandler);
		this._cleanups.push(function() {
			if (self.searchInput) self.searchInput.off('input', inputHandler);
		});

		// Clear button handler
		var clearHandler = function() {
			self.searchInput.el.value = '';
			self._handleSearchInput('');
			self.searchInput.el.focus();
		};
		this.searchClear.on('click', clearHandler);
		this._cleanups.push(function() {
			if (self.searchClear) self.searchClear.off('click', clearHandler);
		});

		// Keyboard handlers
		var keydownHandler = function(e) {
			// Enter key - immediate search
			if (e.key === 'Enter') {
				e.preventDefault();
				if (self.searchTimeout) {
					clearTimeout(self.searchTimeout);
					self.searchTimeout = null;
				}
				self._executeSearch(e.target.value);
			}

			// Escape - clear search
			if (e.key === 'Escape') {
				e.preventDefault();
				self.searchInput.el.value = '';
				self._handleSearchInput('');
			}
		};
		this.searchInput.on('keydown', keydownHandler);
		this._cleanups.push(function() {
			if (self.searchInput) self.searchInput.off('keydown', keydownHandler);
		});
	};

	/**
	 * Handle search input with debounce
	 */
	TableInstance.prototype._handleSearchInput = function(query) {
		var self = this;

		// Update clear button visibility
		if (this.searchClear) {
			this.searchClear.style({
				display: query.length > 0 ? 'flex' : 'none'
			});
		}

		// Clear existing timeout
		if (this.searchTimeout) {
			clearTimeout(this.searchTimeout);
		}

		// Debounce
		this.searchTimeout = setTimeout(function() {
			self._executeSearch(query);
		}, this.config.searchDelay);
	};

	/**
	 * Execute search
	 */
	TableInstance.prototype._executeSearch = function(query) {
		this.searchQuery = query.trim();
		this.currentPage = 1;

		if (this.config.debug) {
			console.log('[Tabla] Search:', this.searchQuery);
		}

		// Determine if using AJAX
		var ajaxUrl = this.config.ajaxUrl ||
			(this.config.ajax && typeof this.config.ajax === 'string' ? this.config.ajax : null) ||
			(this.config.ajax && this.config.ajax.url ? this.config.ajax.url : null);

		// For client-side, apply filters and re-render
		if (!ajaxUrl) {
			this._applyClientFilters();
			this._renderData();
		} else {
			// For server-side, reload data
			this._loadData();
		}

		// Callback
		if (typeof this.config.onSearch === 'function') {
			this.config.onSearch(this.searchQuery, this);
		}

		// Announce results
		if (Announce && this.searchQuery) {
			var count = this.filteredRecords;
			Announce.polite(translate('table.resultsFor', { one: '{count} result found for "{query}"', other: '{count} results found for "{query}"' }, { count: count, query: this.searchQuery }));
		}
	};

	/**
	 * Create action buttons (legacy system - for enableColvis, enableExport, enableImport)
	 * The new button system uses _initButtons with buttons.items, buttons.export, buttons.colvis
	 */
	TableInstance.prototype._createButtons = function(container) {
		var self = this;

		// Check if any legacy buttons are needed
		var hasLegacyButtons = this.config.enableColvis || 
			this.config.enableExport || 
			this.config.enableImport ||
			(Array.isArray(this.config.buttons) && this.config.buttons.length > 0);
		
		// Skip if using new button system or no legacy buttons
		if (!hasLegacyButtons) return;

		var btnGroup = D.div()
			.classAdd('tabla-buttons')
			.appendTo(container);

		// Column visibility
		if (this.config.enableColvis) {
			var colvisBtn = D.create('button')
				.classAdd('tabla-btn', 'tabla-btn-secondary', 'tabla-btn-sm')
				.html(iconHtml('columns') + ' ')
				.append(translate('table.columns', 'Columns'))
				.attr('type', 'button');
			// Use the same dropdown setup as the new button system
			this._setupColumnVisibilityButton(colvisBtn, {}, btnGroup.el);
		}

		// Export buttons
		if (this.config.enableExport) {
			D.create('button')
				.classAdd('tabla-btn', 'tabla-btn-secondary', 'tabla-btn-sm')
				.html(iconHtml('file') + ' CSV')
				.attr('type', 'button')
				.on('click', function() { self._exportCSV(); })
				.appendTo(btnGroup);

			D.create('button')
				.classAdd('tabla-btn', 'tabla-btn-secondary', 'tabla-btn-sm')
				.html(iconHtml('sheet') + ' Excel')
				.attr('type', 'button')
				.on('click', function() { self._exportXLSX(); })
				.appendTo(btnGroup);
		}

		// Import button
		if (this.config.enableImport) {
			D.create('button')
				.classAdd('tabla-btn', 'tabla-btn-primary', 'tabla-btn-sm')
				.html(iconHtml('upload') + ' ')
				.append(translate('table.import', 'Import'))
				.attr('type', 'button')
				.on('click', function() { self._import(); })
				.appendTo(btnGroup);
		}

		// Custom buttons
		if (this.config.buttons && this.config.buttons.length > 0) {
			this.config.buttons.forEach(function(btnConfig) {
				var btn = D.create('button')
					.classAdd('tabla-btn', 'tabla-btn-sm')
					.html(btnConfig.text || btnConfig.label)
					.attr('type', 'button');

				if (btnConfig.className) {
					btn.classAdd(btnConfig.className);
				}

				if (btnConfig.action) {
					btn.on('click', function(e) {
						btnConfig.action.call(self, e, self);
					});
				}

				btn.appendTo(btnGroup);
			});
		}
	};

	// =========================================================================
	// Event Binding
	// =========================================================================

	/**
	 * Stacked cards. With responsive: { stack: 480 }, while the table's own
	 * container is narrower than that, each row is drawn as a card of label and value pairs
	 * (css/tables.css, .tabla--stacked). The labels are the column titles, set as
	 * data-label on every cell after each draw, so a server sends nothing new. Sorting stays
	 * on the header, drawn as a row of buttons, and selection and row actions are the same
	 * elements. Off unless asked for, so an existing table draws as it did.
	 */
	TableInstance.prototype._initStack = function() {
		var rc = this.config.responsive, px = rc && typeof rc === 'object' ? +rc.stack : 0;
		if (!px || typeof window.ResizeObserver !== 'function' || !this.wrapper || !this.wrapper.el || !this.tbody) {
			return;
		}
		var self = this, root = this.wrapper.el;
		root.classList.add('tabla--stackable');
		var label = function() {
			var head = self._headerRow, body = self.tbody && self.tbody.el;
			if (!head || !body) { return; }
			var titles = Array.prototype.map.call(head.children, function(th) {
				var t = th.querySelector('.tabla-header-title');
				return t ? t.textContent.replace(/\s+/g, ' ').trim() : '';
			});
			// the card's title: the titled column with the lowest responsivePriority, else the first
			var best = -1, bestP = Infinity;
			for (var k = 0; k < titles.length; k++) {
				if (!titles[k]) { continue; }
				var col = self.columns[k] || {}, pr = col.responsivePriority === undefined ? 1000 + k : col.responsivePriority;
				if (pr < bestP) { bestP = pr; best = k; }
			}
			var rows = body.querySelectorAll('tr:not(.tabla-details-row)');
			for (var r = 0; r < rows.length; r++) {
				for (var c = 0; c < rows[r].children.length; c++) {
					var td = rows[r].children[c];
					if (titles[c] && td.getAttribute('data-label') !== titles[c]) {
						td.setAttribute('data-label', titles[c]);
					}
					td.classList.toggle('tabla-card-title', c === best);
				}
			}
		};
		var set = function(width) {
			var on = width > 0 && width < px;
			if (on === self._stacked) { return; }
			self._stacked = on;
			root.classList.toggle('tabla--stacked', on);
			if (on) { label(); }
			Bus.emit('tabla:stack', { table: self, stacked: on });
		};
		var ro = new ResizeObserver(function(entries) { set(entries[0].contentRect.width); });
		ro.observe(root);
		var mo = new MutationObserver(function() { if (self._stacked) { label(); } });
		mo.observe(this.tbody.el, { childList: true, subtree: true });
		label();
		set(root.getBoundingClientRect().width);
		this._cleanups.push(function() { ro.disconnect(); mo.disconnect(); });
	};

	/** true while the table is drawn as stacked cards */
	TableInstance.prototype.isStacked = function() {
		return !!this._stacked;
	};

	/**
	 * Bind event handlers
	 */
	TableInstance.prototype._bindEvents = function() {
		var self = this;

		// Resize handler for responsive
		window.addEventListener('resize', this._onResize);
		this._cleanups.push(function() {
			window.removeEventListener('resize', self._onResize);
		});

		this._initStack();

		// Visibility observer for responsive - recalculate when table becomes visible
		if (this.config.responsive && typeof window.IntersectionObserver === 'function') {
			var observeTarget = this.wrapper && this.wrapper.el ? this.wrapper.el : this.container;
			var wasVisible = false;

			this._visibilityObserver = new IntersectionObserver(function(entries) {
				var visible = entries[entries.length - 1].isIntersecting;
				if (visible && !wasVisible) {
					// Table just became visible - force recalculate responsive
					self._determineBreakpoint(true);
				}
				wasVisible = visible;
			}, { threshold: 0.01 });
			this._visibilityObserver.observe(observeTarget);

			this._cleanups.push(function() {
				if (self._visibilityObserver) {
					self._visibilityObserver.disconnect();
					self._visibilityObserver = null;
				}
			});
		}

		// Header click for sorting
		if (this.thead && this.thead.el) {
			this.thead.el.addEventListener('click', this._onSort);
			this._cleanups.push(function() {
				if (self.thead && self.thead.el) {
					self.thead.el.removeEventListener('click', self._onSort);
				}
			});

			// Header keyboard navigation: through the page's shortcut registry when one is handed over
			this._setupHeaderKeyboardShortcuts();

			// Bind select-all handler
			var selectAllCheckbox = this.thead.el.querySelector('.tabla-select-all');
			if (selectAllCheckbox) {
				var selectAllHandler = function(e) {
					self._handleSelectAll(e.target.checked);
				};
				selectAllCheckbox.addEventListener('change', selectAllHandler);
				this._cleanups.push(function() {
					selectAllCheckbox.removeEventListener('change', selectAllHandler);
				});
			}
		}

		// Body click for selection and control
		if (this.tbody && this.tbody.el) {
			this.tbody.el.addEventListener('click', this._onClick);
			this._cleanups.push(function() {
				if (self.tbody && self.tbody.el) {
					self.tbody.el.removeEventListener('click', self._onClick);
				}
			});

			// Body keyboard navigation: through the page's shortcut registry when one is handed over
			this._setupBodyKeyboardShortcuts();

			// Control button click for responsive expand
			var controlClickHandler = function(e) {
				self._handleControlClick(e);
			};
			this.tbody.el.addEventListener('click', controlClickHandler);
			this._cleanups.push(function() {
				if (self.tbody && self.tbody.el) {
					self.tbody.el.removeEventListener('click', controlClickHandler);
				}
			});
		}
	};

	/**
	 * Unbind event handlers
	 */
	TableInstance.prototype._unbindEvents = function() {
		// Execute all cleanup functions
		if (this._cleanups && this._cleanups.length) {
			this._cleanups.forEach(function(fn) {
				try { fn(); } catch (e) { /* ignore */ }
			});
			this._cleanups = [];
		}
	};

	// =========================================================================
	// Data Loading
	// =========================================================================

	/**
	 * Load data from server or render client data
	 */
	TableInstance.prototype._loadData = function() {
		if (this.isDestroyed) return;

		// Determine AJAX URL
		var ajaxUrl = this.config.ajaxUrl || 
			(this.config.ajax && typeof this.config.ajax === 'string' ? this.config.ajax : null) ||
			(this.config.ajax && this.config.ajax.url ? this.config.ajax.url : null);

		if (!ajaxUrl) {
			// Client-side only
			var localNav = this._takePagerNav();
			this._applyClientFilters();
			this._renderData();
			this._settlePagerLoad(localNav);
			return;
		}

		var self = this;

		// A request already in flight is superseded, not waited for: it used to block this one
		// (a page clicked while another loaded was dropped, and the table showed the old page
		// under the new page number). Its response, or its abort, is ignored below.
		if (this._abort) {
			try { this._abort.abort(); } catch (e) { /* already settled */ }
		}
		this._abort = typeof AbortController !== 'undefined' ? new AbortController() : null;
		var signal = this._abort ? this._abort.signal : null;

		this.isLoading = true;
		var draw = ++this._drawCounter;

		// the pager's navigation this request completes (Load more, or a cursor-mode move);
		// null for every other load (a page number, a sort, a search, a reload)
		var nav = this._takePagerNav();

		// Show processing
		this._showProcessing(true);

		// Build request parameters
		var params = this._buildAjaxParams(nav);

		// Make request
		this._doAjaxRequest(ajaxUrl, params, function(response) {
			if (draw !== self._drawCounter || self.isDestroyed) return;
			self._abort = null;
			self._handleAjaxResponse(response, nav);
		}, function(error) {
			if (draw !== self._drawCounter || self.isDestroyed) return;
			self._abort = null;
			self._handleAjaxError(error, nav);
		}, signal);
	};

	/**
	 * Build the parameters of a request for rows
	 */
	TableInstance.prototype._buildAjaxParams = function(nav) {
		var params = {};

		// The request counter, echoed by a server that wants to
		params.draw = this._drawCounter;
		if (this._pagingType === 'cursor') {
			// the cursor the pager asked for, or the page shown again; none on the first page
			var cursor = nav ? nav.cursor : (this.currentPage > 1 ? this._cursor : null);
			if (cursor !== null && cursor !== undefined) {
				params.cursor = cursor;
			}
		} else {
			params.page = this.currentPage;
		}
		params.limit = this.config.pageLength;

		// Search
		if (this.searchQuery) {
			params.search = this.searchQuery;
		}

		// Sort - JSON stringified array
		if (this.sortOrder.length > 0) {
			var sortArray = [];
			var columnMapping = this._getColumnMapping();
			var sortableColumns = this._getSortableColumns();

			for (var i = 0; i < this.sortOrder.length; i++) {
				var sortItem = this.sortOrder[i];
				var columnName = columnMapping[sortItem.column];

				if (columnName && sortableColumns.has(columnName)) {
					sortArray.push({
						column: columnName,
						dir: sortItem.dir
					});
				}
			}

			if (sortArray.length > 0) {
				params.sort = JSON.stringify(sortArray);
			}
		}

		// Extra AJAX data (filters, etc.)
		var extraData = this.config.extraAjaxData;
		if (extraData && typeof extraData === 'object') {
			for (var key in extraData) {
				if (extraData.hasOwnProperty(key)) {
					var value = extraData[key];
					// Skip empty values
					if (value !== null && value !== undefined && value !== '') {
						if (Array.isArray(value) && value.length === 0) {
							continue;
						}
						// Flatten single-item arrays
						if (Array.isArray(value) && value.length === 1) {
							params[key] = value[0];
						} else {
							params[key] = value;
						}
					}
				}
			}
		}

		return params;
	};

	/**
	 * Get column name mapping array
	 */
	TableInstance.prototype._getColumnMapping = function() {
		return this.columns.map(function(col) {
			return col.name || col.data;
		});
	};

	/**
	 * Get set of sortable column names
	 */
	TableInstance.prototype._getSortableColumns = function() {
		var sortable = new Set();
		this.columns.forEach(function(col) {
			if (col.orderable && (col.name || col.data)) {
				sortable.add(col.name || col.data);
			}
		});
		return sortable;
	};

	/**
	 * Execute AJAX request
	 */
	TableInstance.prototype._doAjaxRequest = function(baseUrl, params, onSuccess, onError, signal) {
		var self = this;
		var url = this._buildUrl(baseUrl, params);

		// The api adapter when one is set, else fetch
		if (adapters.api && adapters.api.get) {
			adapters.api.get(url, null, signal ? { signal: signal } : undefined)
				.then(function(response) {
					onSuccess(response);
				})
				.catch(function(error) {
					onError(error);
				});
		} else {
			// Native fetch fallback
			fetch(url, {
				method: 'GET',
				headers: {
					'Accept': 'application/json',
					'X-Requested-With': 'XMLHttpRequest'
				},
				credentials: 'same-origin',
				signal: signal || null
			})
			.then(function(response) {
				if (!response.ok) {
					throw new Error('HTTP ' + response.status);
				}
				return response.json();
			})
			.then(function(data) {
				onSuccess(data);
			})
			.catch(function(error) {
				onError(error);
			});
		}
	};

	/**
	 * Build URL with query parameters
	 */
	TableInstance.prototype._buildUrl = function(baseUrl, params) {
		var url = baseUrl;

		// Check if base URL already has query params
		var hasQuery = url.indexOf('?') !== -1;
		var queryParts = [];

		for (var key in params) {
			if (params.hasOwnProperty(key)) {
				var value = params[key];
				if (Array.isArray(value)) {
					// Handle arrays as multiple params
					for (var i = 0; i < value.length; i++) {
						queryParts.push(encodeURIComponent(key) + '=' + encodeURIComponent(value[i]));
					}
				} else {
					queryParts.push(encodeURIComponent(key) + '=' + encodeURIComponent(value));
				}
			}
		}

		if (queryParts.length > 0) {
			url += (hasQuery ? '&' : '?') + queryParts.join('&');
		}

		return url;
	};

	/**
	 * Handle successful AJAX response
	 */
	TableInstance.prototype._handleAjaxResponse = function(response, nav) {
		this.isLoading = false;
		this._showProcessing(false);

		if (this.config.debug) {
			console.log('[Tabla] _handleAjaxResponse raw response:', response);
		}

		// Extract data using dataSrc or auto-detect
		var data = this._extractData(response);

		if (this.config.debug) {
			console.log('[Tabla] _handleAjaxResponse extracted data:', data);
		}

		// Update totals (a response with no total: what it holds)
		var total = firstCount(response.total, response.recordsTotal);
		var filtered = firstCount(response.total, response.recordsFiltered, total);
		this._totalKnown = filtered !== null;
		this.totalRecords = total !== null ? total : data.length;
		this.filteredRecords = filtered !== null ? filtered : data.length;

		// Store data: Load more adds the page to the rows shown (each row once), anything else
		// replaces them
		if (nav && nav.append && this.config.serverSide) {
			var self = this;
			var seen = {};
			this.data.forEach(function(row) { seen[String(self._rowKey(row))] = true; });
			this.data = this.data.concat(data.filter(function(row) {
				var key = self._rowKey(row);
				return key === undefined || !seen[String(key)];
			}));
		} else {
			this.data = data;
		}
		this.displayData = this.data;

		// cursor mode: the page is the one the response belongs to
		if (this._pagingType === 'cursor') {
			this._commitCursorPage(response, data, nav);
		}

		if (this.config.debug) {
			console.log('[Tabla] _handleAjaxResponse this.displayData:', this.displayData);
		}

		// Clear formatting cache for new data
		this._clearFormattingCache();

		// Update stats callback
		if (typeof this.config.updateStats === 'function') {
			this.config.updateStats(response);
		}

		// Render
		this._renderData();
		if (nav && nav.append) {
			this._settlePagerLoad(nav);
		}

		// Announce data loaded for screen readers
		this._announceDataLoaded();

		// Restore focus if table had focus
		this._restoreFocus();

		if (this.config.debug) {
			console.log('[Tabla] Loaded', data.length, 'rows, total:', this.totalRecords);
		}
	};

	/**
	 * Extract data array from response
	 */
	TableInstance.prototype._extractData = function(response) {
		// Custom dataSrc function
		if (typeof this.config.dataSrc === 'function') {
			return this.config.dataSrc(response);
		}

		// Auto-detect based on tableName
		if (this.config.tableName) {
			var tableName = this.config.tableName;
			var snakeCase = tableName.replace(/-/g, '_');
			var irregularPlural = snakeCase.replace(/ys$/, 'ies');

			var possibleKeys = [tableName, snakeCase, irregularPlural, 'data'];

			for (var i = 0; i < possibleKeys.length; i++) {
				if (response[possibleKeys[i]]) {
					return response[possibleKeys[i]];
				}
			}
		}

		// Fallback to data key or response itself if array
		if (response.data) {
			return response.data;
		}

		if (Array.isArray(response)) {
			return response;
		}

		logWarn('[Tabla] Could not extract data from response');
		return [];
	};

	/**
	 * Tell the person something: through the page's toasts when it handed them over, else
	 * as a line under the table that a screen reader speaks and that clears itself
	 * @param {string} kind - 'error', 'success' or 'info'
	 * @param {string} message
	 * @private
	 */
	TableInstance.prototype._notify = function(kind, message) {
		var self = this;
		this._emit('notice', { kind: kind, message: message });

		var toast = adapters.toast;
		if (toast && typeof (toast[kind] || toast.show) === 'function') {
			(toast[kind] || toast.show).call(toast, message);
			return;
		}

		if (!this.wrapper || !this.wrapper.el) {
			return;
		}

		if (!this._noticeEl) {
			this._noticeEl = D.create('div').classAdd('tabla-notice').attr('aria-live', 'polite');
			this.wrapper.append(this._noticeEl);
		}
		this._noticeEl
			.attr('role', kind === 'error' ? 'alert' : 'status')
			.attr('data-kind', kind)
			.text(message)
			.classAdd('tabla-notice-shown');

		clearTimeout(this._noticeTimer);
		this._noticeTimer = setTimeout(function() {
			if (self._noticeEl) {
				self._noticeEl.classRemove('tabla-notice-shown').text('');
			}
		}, this.config.noticeDuration || 5000);
	};

	/**
	 * Handle AJAX error
	 */
	TableInstance.prototype._handleAjaxError = function(error, nav) {
		this.isLoading = false;
		this._showProcessing(false);

		logError('[Tabla] AJAX error:', error);
		this._emit('error', { error: error });

		// A Load more or a cursor move that failed leaves the rows shown as they were; the
		// pager says so and offers Try again
		if (nav && this.pager) {
			this.pager.setError(error || new Error('Load failed'));
			// Load more moved the page ahead of its rows: back to the page the rows are
			this.currentPage = this.pager.getState().page;
			if (typeof this.config.onError === 'function') {
				this.config.onError(error, this);
			}
			this._notify('error', translate('table.loadError', 'Error loading data. Please try again.'));
			return;
		}

		// Callback
		if (typeof this.config.onError === 'function') {
			this.config.onError(error, this);
		}

		// Render empty state
		this.data = [];
		this.displayData = [];
		this.totalRecords = 0;
		this.filteredRecords = 0;
		this._renderData();

		this._notify('error', translate('table.loadError', 'Error loading data. Please try again.'));
	};

	// =========================================================================
	// Client-Side Data Processing
	// =========================================================================

	/**
	 * Set client-side data
	 */
	TableInstance.prototype._setClientData = function(data) {
		this.data = Array.isArray(data) ? data : [];
		this.totalRecords = this.data.length;

		// Apply client-side filtering
		this._applyClientFilters();

		// Render
		this._renderData();
	};

	/**
	 * Apply client-side search and sort
	 */
	TableInstance.prototype._applyClientFilters = function() {
		var data = this.data.slice(); // Copy

		// Determine if using AJAX
		var ajaxUrl = this.config.ajaxUrl || 
			(this.config.ajax && typeof this.config.ajax === 'string' ? this.config.ajax : null) ||
			(this.config.ajax && this.config.ajax.url ? this.config.ajax.url : null);

		// Client-side search (only if not using server-side)
		if (this.searchQuery && !ajaxUrl) {
			data = this._filterClientData(data, this.searchQuery);
		}

		// Client-side sort (only if not using server-side)
		if (this.sortOrder.length > 0 && !ajaxUrl) {
			data = this._sortClientData(data);
		}

		this.filteredRecords = data.length;
		this.displayData = data;
	};

	/**
	 * Filter data client-side
	 */
	TableInstance.prototype._filterClientData = function(data, query) {
		var self = this;
		var lowerQuery = query.toLowerCase();
		var searchableColumns = this.columns.filter(function(col) {
			return col.searchable;
		});

		if (this.config.fuzzySearch) {
			return this._fuzzyFilter(data, query, searchableColumns);
		}

		// Standard contains search
		return data.filter(function(row) {
			for (var i = 0; i < searchableColumns.length; i++) {
				var col = searchableColumns[i];
				var value = self._getNestedValue(row, col.data);

				if (value !== null && value !== undefined) {
					if (String(value).toLowerCase().indexOf(lowerQuery) !== -1) {
						return true;
					}
				}
			}
			return false;
		});
	};

	/**
	 * Fuzzy filter: rows whose searchable text scores at or over fuzzyThreshold, best first
	 */
	TableInstance.prototype._fuzzyFilter = function(data, query, searchableColumns) {
		var self = this;

		// Build searchable text for each row
		var items = data.map(function(row, index) {
			var searchText = searchableColumns.map(function(col) {
				var value = self._getNestedValue(row, col.data);
				return value != null ? String(value) : '';
			}).join(' ');

			return { index: index, text: searchText, row: row };
		});

		// Perform fuzzy search
		var results = Fuzzy.search(query, items, {
			keys: ['text'],
			threshold: this.config.fuzzyThreshold || 0.3
		});

		return results.map(function(result) {
			return result.item.row;
		});
	};

	/**
	 * Sort data client-side
	 */
	TableInstance.prototype._sortClientData = function(data) {
		var self = this;
		var sortOrder = this.sortOrder;

		return data.sort(function(a, b) {
			for (var i = 0; i < sortOrder.length; i++) {
				var sort = sortOrder[i];
				var col = self.columns[sort.column];
				if (!col) continue;

				var aVal = self._getNestedValue(a, col.data);
				var bVal = self._getNestedValue(b, col.data);

				// Handle null/undefined
				if (aVal == null) aVal = '';
				if (bVal == null) bVal = '';

				// Compare
				var cmp = 0;
				if (typeof aVal === 'number' && typeof bVal === 'number') {
					cmp = aVal - bVal;
				} else {
					cmp = String(aVal).localeCompare(String(bVal));
				}

				if (cmp !== 0) {
					return sort.dir === 'desc' ? -cmp : cmp;
				}
			}
			return 0;
		});
	};

	/**
	 * Get nested value from object using dot notation
	 */
	TableInstance.prototype._getNestedValue = function(obj, path) {
		if (!path || !obj) return null;

		var parts = path.split('.');
		var value = obj;

		for (var i = 0; i < parts.length; i++) {
			if (value === null || value === undefined) return null;
			value = value[parts[i]];
		}

		return value;
	};

	// =========================================================================
	// Processing State
	// =========================================================================

	/**
	 * Show/hide processing overlay
	 */
	TableInstance.prototype._showProcessing = function(show) {
		if (!this.processingOverlay) return;

		if (show) {
			this.processingOverlay.style({ display: 'flex' });
			if (this.tableEl) {
				this.tableEl.attr('aria-busy', 'true');
			}
			// Announce loading for screen readers
			this._announceLoading();
		} else {
			this.processingOverlay.style({ display: 'none' });
			if (this.tableEl) {
				this.tableEl.attr('aria-busy', 'false');
			}
		}
	};

	// =========================================================================
	// Row Rendering
	// =========================================================================

	/**
	 * Built-in column type handlers
	 */
	TableInstance.prototype.COLUMN_TYPES = {
		// Checkbox column for selection
		checkbox: function(data, type, row) {
			if (type !== 'display') return '';
			return '<input type="checkbox" class="tabla-checkbox" />';
		},

		// Expand/collapse control for responsive
		control: function(data, type, row) {
			if (type !== 'display') return '';
			return '<button class="tabla-control" aria-label="' + escapeHtml(translate('table.showDetails', 'Show details')) + '">' +
				iconHtml('plus') + '</button>';
		}
	};

	/**
	 * Render data to table body
	 */
	TableInstance.prototype._renderData = function() {
		var self = this;

		if (this.config.debug) {
			console.log('[Tabla] _renderData:', this.displayData.length, 'rows');
		}

		// Clear tbody
		if (this.tbody && this.tbody.el) {
			this.tbody.el.innerHTML = '';
		}

		// Get page of data
		var pageData = this._getPageData();
		this._lastPageData = pageData;

		if (this.config.debug) {
			console.log('[Tabla] _renderData pageData:', pageData, 'length:', pageData ? pageData.length : 'null');
			console.log('[Tabla] _renderData tbody:', this.tbody, 'tbody.el:', this.tbody ? this.tbody.el : 'null');
		}

		// Check for empty state
		if (pageData.length === 0) {
			this._renderEmptyState();
		} else {
			// Render rows
			pageData.forEach(function(row, rowIndex) {
				var tr = self._renderRow(row, rowIndex);
				self.tbody.el.appendChild(tr.el);
			});
		}

		// Update info and pagination
		this._updateInfo();
		this._updatePagination();

		// Calculate and render aggregations
		if (this._aggregations) {
			this._calculateAggregations();
		}

		// Row animation delay
		this._applyRowAnimations();

		// Draw callback
		if (typeof this.config.drawCallback === 'function') {
			this.config.drawCallback.call(this, this);
		}
		
		// Apply responsive visibility to newly rendered rows
		if (this.config.responsive && this.currentBreakpoint) {
			this._updateResponsiveColumns();
		}

		// Emit event: tabla:draw, a bubbling DOM tabla.draw and onDraw
		this._emit('draw');

		// Announce to screen readers
		if (Announce) {
			var count = this.filteredRecords;
			var msg = count === 0 ? translate('table.noRecords', 'No records found') : translate('table.recordsLoaded', { one: '{count} record loaded', other: '{count} records loaded' }, { count: count });
			Announce.polite(msg);
		}
	};

	/**
	 * Get current page of data
	 */
	TableInstance.prototype._getPageData = function() {
		if (this.config.debug) {
			console.log('[Tabla] _getPageData: serverSide=', this.config.serverSide, 'paging=', this.config.paging, 'currentPage=', this.currentPage);
		}

		// For server-side pagination, the server already returns just the page data
		if (this.config.serverSide) {
			if (this.config.debug) {
				console.log('[Tabla] _getPageData (serverSide): returning', this.displayData.length, 'rows, currentPage:', this.currentPage);
				console.log('[Tabla] _getPageData displayData:', this.displayData);
			}
			return this.displayData;
		}
		
		if (!this.config.paging) {
			return this.displayData;
		}

		var pageLength = this.config.pageLength;

		// Handle "show all" option (-1)
		if (pageLength === -1) {
			return this.displayData;
		}

		// Load more: every page up to the current one
		if (this._pagingType === 'loadmore') {
			return this.displayData.slice(0, this.currentPage * pageLength);
		}

		var start = (this.currentPage - 1) * pageLength;
		var end = start + pageLength;

		return this.displayData.slice(start, end);
	};

	/**
	 * Render a single row
	 */
	TableInstance.prototype._renderRow = function(rowData, rowIndex) {
		var self = this;

		if (this.config.debug) {
			console.log('[Tabla] _renderRow:', rowIndex, 'rowData:', rowData);
		}

		var tr = D.create('tr')
			.classAdd('tabla-row')
			.attr('data-row-index', rowIndex)
			.attr('data-index', rowIndex);

		// Add row ID for selection
		if (this._rowKey(rowData) !== undefined) {
			tr.attr('data-id', this._rowKey(rowData));
		}

		// Selection state
		if (this.config.select && this.selectedIds.has(String(this._rowKey(rowData)))) {
			tr.classAdd('tabla-row-selected');
			tr.attr('aria-selected', 'true');
		}

		// Render cells
		this.columns.forEach(function(col, colIndex) {
			var td = self._renderCell(rowData, col, colIndex, rowIndex);
			tr.el.appendChild(td.el);
		});

		// Add accessibility attributes (after cells are rendered so gridcell roles can be set)
		this._addRowAriaAttributes(tr.el, rowData, rowIndex);

		// Apply conditional formatting
		this._applyConditionalFormatting(rowData, tr.el);

		// CreatedRow callback
		if (typeof this.config.createdRow === 'function') {
			this.config.createdRow.call(this, tr.el, rowData, rowIndex);
		}

		// Row callback
		if (typeof this.config.rowCallback === 'function') {
			this.config.rowCallback.call(this, tr.el, rowData, rowIndex);
		}

		return tr;
	};

	/**
	 * Render a single cell
	 */
	TableInstance.prototype._renderCell = function(rowData, column, colIndex, rowIndex) {
		var td = D.create(column.cellType || 'td')
			.classAdd('tabla-cell')
			.attr('data-column-index', colIndex)
			.attr('data-column', column.data || column.name);

		// Column class
		if (column.className) {
			td.classAdd(column.className);
		}

		// Hidden column
		if (!column.visible) {
			td.classAdd('tabla-hidden');
		}

		// Get raw value
		var rawValue = this._getNestedValue(rowData, column.data);

		if (this.config.debug) {
			console.log('[Tabla] _renderCell: column.data=', column.data, 'rawValue=', rawValue, 'rowData=', rowData);
		}

		// Use default content if value is null/undefined
		if ((rawValue === null || rawValue === undefined) && column.defaultContent) {
			rawValue = column.defaultContent;
		}

		// Render content
		var content = this._renderCellContent(rawValue, column, rowData, rowIndex);

		if (typeof content === 'string') {
			td.html(content);
		} else if (content instanceof Node) {
			td.el.appendChild(content);
		} else if (content && content.el) {
			td.el.appendChild(content.el);
		}

		// CreatedCell callback
		if (typeof column.createdCell === 'function') {
			column.createdCell.call(this, td.el, rawValue, rowData, rowIndex, colIndex);
		}

		return td;
	};

	/**
	 * Render cell content using column renderer
	 */
	TableInstance.prototype._renderCellContent = function(value, column, rowData, rowIndex) {
		var renderer = this._getColumnRenderer(column);

		if (renderer) {
			var meta = {
				row: rowIndex,
				col: column.index,
				settings: this.config
			};
			return renderer(value, 'display', rowData, meta);
		}

		// Apply search highlighting for searchable columns without custom renderer
		if (column.searchable && this.searchQuery) {
			return this._highlightSearch(value);
		}

		return this._escapeHtml(value);
	};

	/**
	 * Highlight search matches in cell content
	 */
	TableInstance.prototype._highlightSearch = function(text) {
		if (!this.searchQuery || !text) return this._escapeHtml(text);

		var query = this.searchQuery.toLowerCase();
		var textStr = String(text);
		var lowerText = textStr.toLowerCase();
		var index = lowerText.indexOf(query);

		if (index === -1) return this._escapeHtml(text);

		// Build highlighted text
		var before = textStr.substring(0, index);
		var match = textStr.substring(index, index + query.length);
		var after = textStr.substring(index + query.length);

		return this._escapeHtml(before) +
			'<mark class="tabla-highlight">' + this._escapeHtml(match) + '</mark>' +
			this._escapeHtml(after);
	};

	/**
	 * Get renderer for column (supports type shorthand)
	 */
	TableInstance.prototype._getColumnRenderer = function(column) {
		// Explicit render function
		if (typeof column.render === 'function') {
			return column.render;
		}

		// Type shorthand from COLUMN_TYPES
		if (column.type && this.COLUMN_TYPES[column.type]) {
			return this.COLUMN_TYPES[column.type];
		}

		// Renderers by name
		if (column.type && Renderers && typeof Renderers[column.type] === 'function') {
			return Renderers[column.type]();
		}

		// No renderer - use default escape
		return null;
	};

	/**
	 * Escape HTML for safe display
	 */
	TableInstance.prototype._escapeHtml = function(text) {
		if (text === null || text === undefined) return '-';
		if (typeof text === 'object') return JSON.stringify(text);

		var div = document.createElement('div');
		div.textContent = String(text);
		return div.innerHTML;
	};

	/**
	 * Render empty state
	 */
	TableInstance.prototype._renderEmptyState = function() {
		// Count visible columns (not hidden by responsive, user toggle, or control column visibility)
		var visibleCount = 0;
		var self = this;
		
		// Check if control column should be hidden (no hidden columns to expand)
		var totalHidden = (this.hiddenColumns ? this.hiddenColumns.length : 0) + 
		                  (this.manuallyHiddenColumns ? this.manuallyHiddenColumns.length : 0);
		var controlColumnVisible = totalHidden > 0;
		
		this.columns.forEach(function(col, index) {
			// Check if this is the control column
			var isControlColumn = col.name === '_control' || col.data === '_control';
			if (isControlColumn && !controlColumnVisible) {
				return; // Skip hidden control column
			}
			
			// Check if column is visible (not responsively hidden and not user-hidden)
			var isResponsivelyHidden = self.hiddenColumns && self.hiddenColumns.indexOf(index) !== -1;
			var isUserHidden = self._columnVisibility && self._columnVisibility[col.data] === false;
			var isVisible = col.visible !== false && !isResponsivelyHidden && !isUserHidden;
			if (isVisible) {
				visibleCount++;
			}
		});
		
		// Fallback to total columns if no visible count determined
		var colSpan = visibleCount > 0 ? visibleCount : this.columns.length;

		var tr = D.create('tr').classAdd('tabla-empty-row');

		var td = D.create('td')
			.attr('colspan', colSpan)
			.classAdd('tabla-empty-cell')
			.appendTo(tr);

		// The page's own empty state when one is handed over
		if (adapters.emptyState && adapters.emptyState.html) {
			var emptyHtml = adapters.emptyState.html({
				icon: 'inbox',
				title: this.config.emptyMessage || translate('table.empty', 'No data available'),
				compact: true
			});
			td.el.innerHTML = emptyHtml;
		} else {
			D.div()
				.classAdd('tabla-empty')
				.child(
					iconEl('file', 'tabla-empty-icon'),
					D.span().text(this.config.emptyMessage || translate('table.empty', 'No data available'))
				)
				.appendTo(td);
		}

		this.tbody.el.appendChild(tr.el);
	};

	/**
	 * Apply row animation delays for staggered entrance
	 */
	TableInstance.prototype._applyRowAnimations = function() {
		if (!this.tbody || !this.tbody.el) return;

		var rows = this.tbody.el.querySelectorAll('.tabla-row');
		for (var i = 0; i < rows.length; i++) {
			rows[i].style.animationDelay = (i * 0.03) + 's';
		}
	};

	// =========================================================================
	// Conditional Formatting
	// =========================================================================

	/**
	 * Initialize Conditional Formatting
	 */
	TableInstance.prototype._initConditionalFormatting = function() {
		var config = this.config.conditionalFormatting;
		if (!config || !config.enabled) return;

		this._formattingRules = config.rules || [];
		this._formattingCache = new Map();
	};

	/**
	 * Apply conditional formatting during render
	 */
	TableInstance.prototype._applyConditionalFormatting = function(row, rowElement) {
		var self = this;

		if (!this._formattingRules || this._formattingRules.length === 0) return;

		this._formattingRules.forEach(function(rule) {
			if (rule.enabled === false) return;

			if (rule.target === 'row') {
				self._applyRowRule(rule, row, rowElement);
			} else if (rule.target === 'cell') {
				self._applyCellRule(rule, row, rowElement);
			}
		});
	};

	/**
	 * Apply row-level formatting rule
	 */
	TableInstance.prototype._applyRowRule = function(rule, row, rowElement) {
		var matches = false;

		if (typeof rule.condition === 'function') {
			matches = rule.condition(row);
		} else if (rule.expression) {
			matches = this._evaluateExpression(rule.expression, row);
		}

		if (matches) {
			if (rule.style) {
				this._applyStyles(rowElement, rule.style);
			}
			if (rule.className) {
				rowElement.classList.add(rule.className);
			}

			this._triggerRuleApplied(rule, rowElement, row);
		}
	};

	/**
	 * Apply cell-level formatting rule
	 */
	TableInstance.prototype._applyCellRule = function(rule, row, rowElement) {
		var cell = rowElement.querySelector('[data-column="' + rule.column + '"]');
		if (!cell) return;

		var value = this._getNestedValue(row, rule.column);

		switch (rule.type) {
			case 'colorScale':
				this._applyColorScale(rule, value, cell);
				break;
			case 'dataBar':
				this._applyDataBar(rule, value, cell, row);
				break;
			case 'iconSet':
				this._applyIconSet(rule, value, cell);
				break;
			default:
				this._applyValueConditions(rule, value, cell, row);
		}
	};

	/**
	 * Apply simple value conditions
	 */
	TableInstance.prototype._applyValueConditions = function(rule, value, cell, row) {
		var self = this;

		if (!rule.conditions) return;

		rule.conditions.forEach(function(condition) {
			var matches = false;

			if (condition.operator) {
				matches = self._evaluateOperator(condition.operator, value, condition.value);
			} else if (condition.value !== undefined) {
				matches = value === condition.value;
			} else if (typeof condition.test === 'function') {
				matches = condition.test(value, row);
			}

			if (matches) {
				if (condition.style) {
					self._applyStyles(cell, condition.style);
				}
				if (condition.className) {
					cell.classList.add(condition.className);
				}

				self._triggerRuleApplied(rule, cell, row);
			}
		});
	};

	/**
	 * Evaluate comparison operator
	 */
	TableInstance.prototype._evaluateOperator = function(operator, value, compareValue) {
		switch (operator) {
			case '===':
			case '==':
				return value == compareValue;
			case '!==':
			case '!=':
				return value != compareValue;
			case '>':
				return value > compareValue;
			case '>=':
				return value >= compareValue;
			case '<':
				return value < compareValue;
			case '<=':
				return value <= compareValue;
			case 'contains':
				return String(value).indexOf(compareValue) !== -1;
			case 'startsWith':
				return String(value).indexOf(compareValue) === 0;
			case 'endsWith':
				return String(value).slice(-compareValue.length) === compareValue;
			case 'between':
				return Array.isArray(compareValue) && value >= compareValue[0] && value <= compareValue[1];
			case 'in':
				return Array.isArray(compareValue) && compareValue.indexOf(value) !== -1;
			case 'empty':
				return value === null || value === undefined || value === '';
			case 'notEmpty':
				return value !== null && value !== undefined && value !== '';
			default:
				return false;
		}
	};

	/**
	 * Evaluate expression string
	 */
	TableInstance.prototype._evaluateExpression = function(expression, row) {
		try {
			var func = new Function('row', 'return ' + expression);
			return func(row);
		} catch (e) {
			logWarn('[Tabla] Failed to evaluate expression:', expression, e);
			return false;
		}
	};

	/**
	 * Apply color scale gradient
	 */
	TableInstance.prototype._applyColorScale = function(rule, value, cell) {
		var config = rule.colorScale;
		var numValue = parseFloat(value);

		if (isNaN(numValue)) return;

		var minVal = config.min.value === 'auto' ? this._getColumnMin(rule.column) : config.min.value;
		var maxVal = config.max.value === 'auto' ? this._getColumnMax(rule.column) : config.max.value;

		var color;

		if (config.mid) {
			var midVal = config.mid.value === 'auto' ? (minVal + maxVal) / 2 : config.mid.value;

			if (numValue <= minVal) {
				color = config.min.color;
			} else if (numValue >= maxVal) {
				color = config.max.color;
			} else if (numValue <= midVal) {
				var ratio = (numValue - minVal) / (midVal - minVal);
				color = this._interpolateColor(config.min.color, config.mid.color, ratio);
			} else {
				var ratio = (numValue - midVal) / (maxVal - midVal);
				color = this._interpolateColor(config.mid.color, config.max.color, ratio);
			}
		} else {
			var ratio = (numValue - minVal) / (maxVal - minVal);
			ratio = Math.max(0, Math.min(1, ratio));
			color = this._interpolateColor(config.min.color, config.max.color, ratio);
		}

		cell.style.backgroundColor = color;
	};

	/**
	 * Interpolate between two colors
	 */
	TableInstance.prototype._interpolateColor = function(color1, color2, ratio) {
		var rgb1 = this._hexToRgb(color1);
		var rgb2 = this._hexToRgb(color2);

		if (!rgb1 || !rgb2) return color1;

		var r = Math.round(rgb1.r + (rgb2.r - rgb1.r) * ratio);
		var g = Math.round(rgb1.g + (rgb2.g - rgb1.g) * ratio);
		var b = Math.round(rgb1.b + (rgb2.b - rgb1.b) * ratio);

		return 'rgb(' + r + ',' + g + ',' + b + ')';
	};

	/**
	 * Convert hex to RGB
	 */
	TableInstance.prototype._hexToRgb = function(hex) {
		if (hex.indexOf('rgb') === 0) {
			var match = hex.match(/(\d+),\s*(\d+),\s*(\d+)/);
			if (match) {
				return { r: parseInt(match[1]), g: parseInt(match[2]), b: parseInt(match[3]) };
			}
			return null;
		}

		var result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
		return result ? {
			r: parseInt(result[1], 16),
			g: parseInt(result[2], 16),
			b: parseInt(result[3], 16)
		} : null;
	};

	/**
	 * Apply data bar
	 */
	TableInstance.prototype._applyDataBar = function(rule, value, cell, row) {
		var config = rule.dataBar;
		var numValue = parseFloat(value);

		if (isNaN(numValue)) return;

		var min = config.min === 'auto' ? this._getColumnMin(rule.column) : config.min;
		var max = config.max === 'auto' ? this._getColumnMax(rule.column) : config.max;

		var percentage = ((numValue - min) / (max - min)) * 100;
		percentage = Math.max(0, Math.min(100, percentage));

		var container = D.create('div')
			.classAdd('tabla-data-bar-container');

		var bar = D.create('div')
			.classAdd('tabla-data-bar')
			.style({
				width: percentage + '%',
				background: config.color || 'var(--tabla-accent)'
			});

		container.el.appendChild(bar.el);

		if (config.showValue !== false) {
			var valueSpan = D.create('span')
				.classAdd('tabla-data-bar-value')
				.text(cell.textContent);
			container.el.appendChild(valueSpan.el);
		}

		cell.innerHTML = '';
		cell.appendChild(container.el);
	};

	/**
	 * Get column minimum value
	 */
	TableInstance.prototype._getColumnMin = function(column) {
		var cacheKey = 'min_' + column;
		if (this._formattingCache.has(cacheKey)) {
			return this._formattingCache.get(cacheKey);
		}

		var min = Infinity;
		var self = this;
		this.data.forEach(function(row) {
			var val = parseFloat(self._getNestedValue(row, column));
			if (!isNaN(val) && val < min) min = val;
		});

		this._formattingCache.set(cacheKey, min);
		return min;
	};

	/**
	 * Get column maximum value
	 */
	TableInstance.prototype._getColumnMax = function(column) {
		var cacheKey = 'max_' + column;
		if (this._formattingCache.has(cacheKey)) {
			return this._formattingCache.get(cacheKey);
		}

		var max = -Infinity;
		var self = this;
		this.data.forEach(function(row) {
			var val = parseFloat(self._getNestedValue(row, column));
			if (!isNaN(val) && val > max) max = val;
		});

		this._formattingCache.set(cacheKey, max);
		return max;
	};

	/**
	 * Apply icon set
	 */
	TableInstance.prototype._applyIconSet = function(rule, value, cell) {
		var config = rule.iconSet;
		var numValue = parseFloat(value);
		var matchedIcon = null;

		for (var i = 0; i < config.icons.length; i++) {
			var iconRule = config.icons[i];
			if (this._evaluateOperator(iconRule.operator, numValue, iconRule.value)) {
				matchedIcon = iconRule;
				break;
			}
		}

		if (!matchedIcon) return;

		var icon = iconFrom(matchedIcon.icon, 'tabla-icon-set-icon');
		icon.style({ color: matchedIcon.color || 'inherit' });

		var originalContent = cell.textContent;
		var position = config.position || 'left';

		switch (position) {
			case 'left':
				cell.innerHTML = '';
				cell.appendChild(icon.el);
				if (config.showValue !== false) {
					cell.appendChild(document.createTextNode(' ' + originalContent));
				}
				break;
			case 'right':
				cell.innerHTML = '';
				if (config.showValue !== false) {
					cell.appendChild(document.createTextNode(originalContent + ' '));
				}
				cell.appendChild(icon.el);
				break;
			case 'replace':
				cell.innerHTML = '';
				cell.appendChild(icon.el);
				break;
		}
	};

	/**
	 * Apply styles object to element
	 */
	TableInstance.prototype._applyStyles = function(element, styles) {
		for (var prop in styles) {
			if (styles.hasOwnProperty(prop)) {
				element.style[prop] = styles[prop];
			}
		}
	};

	/**
	 * Trigger rule applied callback
	 */
	TableInstance.prototype._triggerRuleApplied = function(rule, element, row) {
		var config = this.config.conditionalFormatting;
		if (config && typeof config.onRuleApplied === 'function') {
			config.onRuleApplied(rule, element, row);
		}
	};

	/**
	 * Clear formatting cache (call on data change)
	 */
	TableInstance.prototype._clearFormattingCache = function() {
		if (this._formattingCache) {
			this._formattingCache.clear();
		}
	};

	// =========================================================================
	// Info & Pagination
	// =========================================================================

	/**
	 * Update info text
	 */
	TableInstance.prototype._updateInfo = function() {
		if (!this.info || !this.info.el) return;

		var pageLength = this.config.pageLength;
		var shown = (this._lastPageData || []).length;
		var start = (this.currentPage - 1) * pageLength + 1;
		var end = Math.min(start + pageLength - 1, this.filteredRecords);
		var total = this.filteredRecords;
		var grandTotal = this.totalRecords;

		if (!this.config.paging || pageLength <= 0 || this._pagingType === 'loadmore') {
			// everything up to here is on the page
			start = 1;
			end = shown;
		} else if (this._pagingType === 'cursor') {
			end = start + shown - 1;
		}

		if (this.config.debug) {
			console.log('[Tabla] _updateInfo: pageLength=', pageLength, 'start=', start, 'end=', end, 'total=', total, 'grandTotal=', grandTotal);
			console.log('[Tabla] _updateInfo: infoTemplate=', this.config.infoTemplate);
		}

		if (total === 0) {
			start = 0;
			end = 0;
		}

		// Build info text with locale formatting
		var numLocale = localeCode();
		var template = this.config.infoTemplate;
		if (!this._totalKnown) {
			// a cursor-paged server that sends no total: no "of N"
			template = translate('table.infoNoTotal', 'Showing {start} to {end}');
		}
		var text = template
			.replace('{start}', start.toLocaleString(numLocale))
			.replace('{end}', end.toLocaleString(numLocale))
			.replace('{total}', total.toLocaleString(numLocale));

		// Show filtered count if different from total
		if (this._totalKnown && grandTotal !== total && grandTotal > 0) {
			text += ' ' + translate('table.filteredFrom', '(filtered from {total} total entries)', { total: grandTotal.toLocaleString(numLocale) });
		}

		this.info.el.textContent = text;
	};

	/**
	 * The paging type, settled once: config.pagingType, where it can apply. 'cursor' needs a
	 * server (serverSide and an ajax URL) to send the cursor to.
	 * @returns {string} 'pages' | 'simple' | 'loadmore' | 'cursor'
	 */
	TableInstance.prototype._resolvePagingType = function() {
		var type = this.config.pagingType || 'pages';
		if (type !== 'pages' && type !== 'simple' && type !== 'loadmore' && type !== 'cursor') {
			logWarn('[Tabla] pagingType "' + type + '" is not one of pages, simple, loadmore, cursor; using "pages"');
			type = 'pages';
		}
		var ajaxUrl = this.config.ajaxUrl || (this.config.ajax && (typeof this.config.ajax === 'string' ? this.config.ajax : this.config.ajax.url));
		if (type === 'cursor' && !(this.config.serverSide && ajaxUrl)) {
			logWarn('[Tabla] pagingType "cursor" needs serverSide and an ajax URL; using "simple"');
			type = 'simple';
		}
		return type;
	};

	/**
	 * The controls: a Pager instance in the footer's .tabla-pagination. The
	 * table keeps its own state (currentPage, pageLength, filteredRecords) and its own
	 * requests; the pager draws the controls from that state (_updatePagination) and tells the
	 * table where to go (_onPagerNavigate). Without Pager there are no controls.
	 * @private
	 */
	TableInstance.prototype._initPager = function() {
		var self = this;
		this._pagingType = this._resolvePagingType();
		if (!this.config.paging || !this.pagination) return;
		if (!Pager) {
			logWarn('[Tabla] paging needs Pager (js/core/pagination.js): no page controls');
			return;
		}

		var type = this._pagingType;
		this.pager = Pager.init(this.pagination.el, {
			id: this.id + '-pagination',
			mode: type === 'cursor' ? 'cursor' : 'offset',
			controls: type === 'cursor' ? 'simple' : type,
			pageSize: this.config.pageLength,
			maxPageSize: Math.max(100000, this.config.pageLength),
			total: null,
			maxButtons: 7,
			showInfo: false,             // the table's own info line says it
			hideSinglePage: true,
			// the table announces page changes itself (a11y.announcePageChange); Load more's
			// "10 more items loaded" is the pager's
			announce: type === 'loadmore',
			labels: {
				label: function() { return translate('table.pagination', 'Table pagination'); },
				loadMore: function() { return translate('table.loadMore', 'Show more rows'); },
				allLoaded: function() { return translate('table.allLoaded', 'All rows shown'); }
			},
			onChange: function(state, meta) {
				if (meta && meta.navigate) {
					self._onPagerNavigate(state, meta.req);
				}
			}
		});
	};

	/**
	 * The pager was used (a page number, previous/next, Load more). Pages by number move at
	 * once (the pager has already moved); Load more and cursor moves are completed when their
	 * rows are in (_settlePagerLoad, _commitCursorPage).
	 * @private
	 */
	TableInstance.prototype._onPagerNavigate = function(state, req) {
		if (!req) return;
		if (this._pagingType === 'cursor' || req.append) {
			this._pagerNav = req;
			if (req.append) {
				this.currentPage = req.page;
			}
			this._loadData();
			if (req.append) {
				this._emitPage();
			}
			return;
		}
		this._goToPage(state.page);
	};

	/**
	 * @returns {Object|null} the navigation a load is about to complete (and forgets it)
	 * @private
	 */
	TableInstance.prototype._takePagerNav = function() {
		var nav = this._pagerNav || null;
		this._pagerNav = null;
		return nav;
	};

	/**
	 * A Load more is in: tell the pager which rows it added
	 * @private
	 */
	TableInstance.prototype._settlePagerLoad = function(nav) {
		if (!nav || !this.pager || !nav.append) return;
		var before = this.pager.getState().loaded || 0;
		var rows = this._lastPageData || [];
		this.pager.setResult({ items: rows.slice(before), total: this.filteredRecords });
	};

	/**
	 * Cursor mode: the response's page is now the page shown. A move the pager asked for
	 * commits (its back-stack, the next cursor); a first page (a sort, a search, reload(true))
	 * starts the pager over; the page shown, reloaded, just learns its next cursor again.
	 * @private
	 */
	TableInstance.prototype._commitCursorPage = function(response, data, nav) {
		var pager = this.pager;
		var next = response.nextCursor !== undefined ? response.nextCursor :
			(response.next_cursor !== undefined ? response.next_cursor : null);
		var prev = response.prevCursor !== undefined ? response.prevCursor :
			(response.prev_cursor !== undefined ? response.prev_cursor : undefined);
		if (!pager) {
			this._cursor = null;
			return;
		}
		var result = { items: data, nextCursor: next };
		if (prev !== undefined) { result.prevCursor = prev; }
		if (nav) {
			pager.setResult(result);
		} else if (this.currentPage <= 1) {
			pager.reset({ load: false });
			pager.setResult(result);
		} else {
			pager.setCursors({ next: next });
		}
		var state = pager.getState();
		var moved = nav && state.page !== this.currentPage;
		this._cursor = state.cursor;
		this.currentPage = state.page;
		if (moved) {
			this._announcePageChange();
			this._emitPage();
		}
	};

	/**
	 * Draw the pager from the table's state (the page, the page length, the rows there are)
	 */
	TableInstance.prototype._updatePagination = function() {
		var pager = this.pager;
		if (!this.config.paging || !pager) return;
		// a Load more or cursor move in flight: its result settles the pager; cursor mode's
		// pages are the pager's own (_commitCursorPage)
		if (pager.isLoading() || this._pagingType === 'cursor') return;

		var state = pager.getState();
		var want = {
			page: this.currentPage,
			pageSize: this.config.pageLength,
			total: this.filteredRecords
		};
		if (this._pagingType === 'loadmore') {
			want.loaded = (this._lastPageData || []).length;
		}
		var changed = false;
		for (var key in want) {
			if (want.hasOwnProperty(key) && state[key] !== want[key]) { changed = true; }
		}
		if (changed) {
			pager.setState(want);
		}
	};

	/**
	 * Get total number of pages
	 */
	TableInstance.prototype._getTotalPages = function() {
		if (this.config.pageLength <= 0) return 1;
		return Math.ceil(this.filteredRecords / this.config.pageLength);
	};

	/**
	 * Go to specific page: a number, or 'first', 'last', 'next', 'previous' ('prev')
	 */
	TableInstance.prototype._goToPage = function(page) {
		var totalPages = this._getTotalPages();

		if (page === 'prev' || page === 'previous') {
			page = this.currentPage - 1;
		} else if (page === 'next') {
			page = this.currentPage + 1;
		} else if (page === 'first') {
			page = 1;
		} else if (page === 'last') {
			page = totalPages;
		}

		page = parseInt(page, 10);

		if (isNaN(page) || page < 1 || page > totalPages) return;
		if (page === this.currentPage) return;

		this.currentPage = page;
		this._loadData();

		// Announce page change for screen readers
		this._announcePageChange();
		this._emitPage();
	};

	/**
	 * The page changed: onPage(page, table), a tabla:page event and a bubbling DOM
	 * tabla.page event
	 * @private
	 */
	TableInstance.prototype._emitPage = function() {
		var info = this.page();
		if (Bus) {
			Bus.emit('tabla:page', { table: this, id: this.id, page: this.currentPage, info: info });
		}
		if (this.wrapper && this.wrapper.el) {
			this.wrapper.el.dispatchEvent(new CustomEvent('tabla.page', {
				bubbles: true,
				detail: { table: this, page: this.currentPage, info: info }
			}));
		}
		if (typeof this.config.onPage === 'function') {
			this.config.onPage(this.currentPage, this);
		}
	};

	/**
	 * A new page length. The first row shown stays in view: its page under the new length
	 * shows. Load more and cursor paging start again from the first page.
	 * @param {number} length - rows per page, -1 for all
	 * @private
	 */
	TableInstance.prototype._setPageLength = function(length) {
		var old = this.config.pageLength;
		var firstRow = old > 0 ? (this.currentPage - 1) * old : 0;
		this.config.pageLength = length;
		if (this._pagingType === 'loadmore' || this._pagingType === 'cursor' || length <= 0) {
			this.currentPage = 1;
		} else {
			this.currentPage = Math.floor(firstRow / length) + 1;
		}
		if (this.pager && this._pagingType !== 'cursor') {
			this.pager.setState({ pageSize: length, page: this.currentPage });
		}
		this._loadData();
	};

	/**
	 * Load more rows (pagingType 'loadmore'): the next page, added to those shown
	 * @returns {this}
	 */
	TableInstance.prototype.loadMore = function() {
		if (this.pager && this._pagingType === 'loadmore') {
			this.pager.loadMore();
		}
		return this;
	};

	/**
	 * The Pager instance drawing the controls (null without paging)
	 * @returns {Object|null}
	 */
	TableInstance.prototype.getPagination = function() {
		return this.pager;
	};

	// =========================================================================
	// Sorting
	// =========================================================================

	/**
	 * Handle header click for sorting
	 */
	TableInstance.prototype._handleSort = function(e) {
		if (!this.config.ordering) return;

		var th = e.target.closest('th.tabla-sortable');
		if (!th) return;

		var columnIndex = parseInt(th.getAttribute('data-column-index'), 10);
		var column = this.columns[columnIndex];

		if (!column || !column.orderable) return;

		// Determine new direction
		var currentSort = this._getColumnSort(columnIndex);
		var newDir = this._getNextSortDirection(currentSort);

		// Multi-sort with Shift key, otherwise single column
		if (e.shiftKey && this.config.multiSort) {
			this._addSort(columnIndex, newDir);
		} else {
			this._setSort(columnIndex, newDir);
		}

		// Update visual indicators
		this._updateSortIndicators();

		// Reload data
		this.currentPage = 1;
		this._loadData();

		// Callback
		if (typeof this.config.onOrder === 'function') {
			this.config.onOrder(this.sortOrder, this);
		}

		// Emit event
		if (Bus) {
			Bus.emit('tabla:order', { table: this, id: this.id, order: this.sortOrder });
		}

		// Announce sort change for screen readers
		var dir = newDir === 'asc' ? 'asc' : newDir === 'desc' ? 'desc' : 'asc';
		this._announceSortChange(column.title, dir);
	};

	/**
	 * Setup header keyboard shortcuts
	 */
	TableInstance.prototype._setupHeaderKeyboardShortcuts = function() {
		var self = this;

		if (!this.thead || !this.thead.el) return;

		// Ensure thead has ID for scoping
		if (!this.thead.el.id) {
			this.thead.el.id = 'tabla-thead-' + this.instanceId;
		}

		if (adapters.keyboard) {
			var headerKeys = [
				{ key: 'enter', description: translate('table.sortColumn', 'Sort column') },
				{ key: 'space', description: translate('table.sortColumn', 'Sort column') },
				{ key: 'arrowright', description: translate('table.nextHeader', 'Next header') },
				{ key: 'arrowdown', description: translate('table.nextHeader', 'Next header') },
				{ key: 'arrowleft', description: translate('table.previousHeader', 'Previous header') },
				{ key: 'arrowup', description: translate('table.previousHeader', 'Previous header') }
			];

			headerKeys.forEach(function(keyDef) {
				self._keyboardUnregisters.push(adapters.keyboard.register({
					key: keyDef.key,
					scope: '#' + self.thead.el.id,
					handler: function(e) {
						self._handleHeaderKeydown(e);
					},
					description: keyDef.description,
					group: translate('table.headerGroup', 'Table Header'),
					preventDefault: true
				}));
			});
		} else {
			// No shortcut registry handed over: the table listens itself
			this.thead.el.addEventListener('keydown', this._onHeaderKeyDown);
			this._cleanups.push(function() {
				if (self.thead && self.thead.el) {
					self.thead.el.removeEventListener('keydown', self._onHeaderKeyDown);
				}
			});
		}
	};

	/**
	 * Setup body keyboard shortcuts
	 */
	TableInstance.prototype._setupBodyKeyboardShortcuts = function() {
		var self = this;

		if (!this.tbody || !this.tbody.el) return;

		// Ensure tbody has ID for scoping
		if (!this.tbody.el.id) {
			this.tbody.el.id = 'tabla-tbody-' + this.instanceId;
		}

		if (adapters.keyboard) {
			var bodyKeys = [
				{ key: 'space', description: translate('table.toggleRow', 'Toggle row selection') },
				{ key: 'arrowdown', description: translate('table.nextRow', 'Focus next row') },
				{ key: 'arrowup', description: translate('table.previousRow', 'Focus previous row') }
			];

			bodyKeys.forEach(function(keyDef) {
				self._keyboardUnregisters.push(adapters.keyboard.register({
					key: keyDef.key,
					scope: '#' + self.tbody.el.id,
					handler: function(e) {
						self._handleKeyDown(e);
					},
					description: keyDef.description,
					group: translate('table.bodyGroup', 'Table Body'),
					preventDefault: true
				}));
			});

			// Ctrl+A for select all (multi-select only)
			if (this.config.selectable === 'multi') {
				this._keyboardUnregisters.push(adapters.keyboard.register({
					key: 'a',
					mod: true,
					scope: '#' + this.tbody.el.id,
					handler: function(e) {
						self._handleKeyDown(e);
					},
					description: translate('table.selectAll', 'Select all rows'),
					group: translate('table.bodyGroup', 'Table Body'),
					preventDefault: true
				}));
			}
		} else {
			// No shortcut registry handed over: the table listens itself
			this.tbody.el.addEventListener('keydown', this._onKeyDown);
			this._cleanups.push(function() {
				if (self.tbody && self.tbody.el) {
					self.tbody.el.removeEventListener('keydown', self._onKeyDown);
				}
			});
		}
	};

	/**
	 * Handle keyboard navigation on headers
	 */
	TableInstance.prototype._handleHeaderKeydown = function(e) {
		if (!this.config.ordering) return;

		var th = e.target.closest('th.tabla-sortable');
		if (!th) return;

		// Enter or Space to sort
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			this._handleSort(e);
			return;
		}

		// Arrow key navigation between sortable headers
		var headers = this.thead.el.querySelectorAll('th.tabla-sortable');
		var headerArray = Array.prototype.slice.call(headers);
		var currentIndex = headerArray.indexOf(th);

		if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
			e.preventDefault();
			var next = headers[currentIndex + 1];
			if (next) next.focus();
		} else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
			e.preventDefault();
			var prev = headers[currentIndex - 1];
			if (prev) prev.focus();
		}
	};

	/**
	 * Get current sort direction for column
	 */
	TableInstance.prototype._getColumnSort = function(columnIndex) {
		for (var i = 0; i < this.sortOrder.length; i++) {
			if (this.sortOrder[i].column === columnIndex) {
				return this.sortOrder[i].dir;
			}
		}
		return null;
	};

	/**
	 * Get next sort direction in cycle: null -> asc -> desc -> null
	 */
	TableInstance.prototype._getNextSortDirection = function(current) {
		if (current === null || current === undefined) {
			return 'asc';
		} else if (current === 'asc') {
			return 'desc';
		} else {
			return null; // Remove sort
		}
	};

	/**
	 * Set single column sort (clears others)
	 */
	TableInstance.prototype._setSort = function(columnIndex, direction) {
		if (direction === null) {
			this.sortOrder = [];
		} else {
			this.sortOrder = [{
				column: columnIndex,
				dir: direction
			}];
		}
	};

	/**
	 * Add/update sort for column (multi-column)
	 */
	TableInstance.prototype._addSort = function(columnIndex, direction) {
		var existingIndex = -1;
		for (var i = 0; i < this.sortOrder.length; i++) {
			if (this.sortOrder[i].column === columnIndex) {
				existingIndex = i;
				break;
			}
		}

		if (direction === null) {
			if (existingIndex !== -1) {
				this.sortOrder.splice(existingIndex, 1);
			}
		} else if (existingIndex !== -1) {
			this.sortOrder[existingIndex].dir = direction;
		} else {
			this.sortOrder.push({
				column: columnIndex,
				dir: direction
			});
		}
	};

	/**
	 * Update visual sort indicators on headers
	 */
	TableInstance.prototype._updateSortIndicators = function() {
		if (!this.thead || !this.thead.el) return;

		var self = this;
		var headers = this.thead.el.querySelectorAll('th.tabla-sortable');

		for (var i = 0; i < headers.length; i++) {
			var th = headers[i];
			var columnIndex = parseInt(th.getAttribute('data-column-index'), 10);
			var sortDir = self._getColumnSort(columnIndex);
			var sortIndex = self._getSortIndex(columnIndex);

			// Remove existing sort classes
			th.classList.remove('tabla-sort-asc', 'tabla-sort-desc');

			// Remove sort order badge
			var orderBadge = th.querySelector('.tabla-sort-order');
			if (orderBadge) orderBadge.parentNode.removeChild(orderBadge);

			if (sortDir) {
				// Add direction class
				th.classList.add('tabla-sort-' + sortDir);

				// Set aria-sort
				th.setAttribute('aria-sort', sortDir === 'asc' ? 'ascending' : 'descending');

				// Show order number for multi-sort
				if (self.sortOrder.length > 1 && sortIndex !== -1) {
					var badge = document.createElement('span');
					badge.className = 'tabla-sort-order';
					badge.textContent = sortIndex + 1;
					th.appendChild(badge);
				}
			} else {
				th.setAttribute('aria-sort', 'none');
			}
		}
	};

	/**
	 * Get position of column in sort order (for multi-sort numbering)
	 */
	TableInstance.prototype._getSortIndex = function(columnIndex) {
		for (var i = 0; i < this.sortOrder.length; i++) {
			if (this.sortOrder[i].column === columnIndex) {
				return i;
			}
		}
		return -1;
	};

	// =========================================================================
	// Placeholder Methods (implemented in later phases)
	// =========================================================================

	/**
	 * Handle window resize (Responsive)
	 */
	TableInstance.prototype._handleResize = function() {
		// The ResizeObserver set up with responsive does this work
	};

	/**
	 * A row's identity for selection, data-id and lookups: config.rowId names its key
	 * ('id' by default) or is a function of the row
	 */
	TableInstance.prototype._rowKey = function(row) {
		if (!row) return undefined;
		var key = this.config.rowId;
		return typeof key === 'function' ? key(row) : row[key || 'id'];
	};

	/**
	 * Handle row click for selection
	 */
	TableInstance.prototype._handleClick = function(e) {
		// a click on a row, not on a control in it, is onRowClick's as Enter is
		if (typeof this.config.onRowClick === 'function' &&
			!e.target.closest('a, button, input, select, textarea, label, [data-action], .actions-column, .tabla-control-btn')) {
			var clicked = e.target.closest('.tabla-row');
			var clickedData = clicked ? this.data[parseInt(clicked.getAttribute('data-index'), 10)] : null;
			if (clickedData) {
				this.config.onRowClick(clickedData, clicked);
			}
		}

		if (this.config.selectable === 'none') return;

		// Check if clicking on checkbox
		var checkbox = e.target.closest('.tabla-select-row');
		if (checkbox) {
			this._handleCheckboxClick(e, checkbox);
			return;
		}

		// Check if clicking on control button (don't select)
		if (e.target.closest('.tabla-control-btn')) return;

		// Check if clicking on action button (don't select)
		if (e.target.closest('.actions-column') || e.target.closest('[data-action]')) return;

		// Row click selection
		var row = e.target.closest('.tabla-row');
		if (row) {
			this._handleRowClick(e, row);
		}
	};

	/**
	 * Handle checkbox click
	 */
	TableInstance.prototype._handleCheckboxClick = function(e, checkbox) {
		var row = checkbox.closest('.tabla-row');
		if (!row) return;

		var rowId = row.getAttribute('data-id');
		var rowIndex = parseInt(row.getAttribute('data-row-index'), 10);

		if (checkbox.checked) {
			this._selectRow(rowId, rowIndex, e.shiftKey);
		} else {
			this._deselectRow(rowId);
		}

		e.stopPropagation();
	};

	/**
	 * Handle row click (non-checkbox)
	 */
	TableInstance.prototype._handleRowClick = function(e, row) {
		var rowId = row.getAttribute('data-id');
		var rowIndex = parseInt(row.getAttribute('data-row-index'), 10);

		if (this.config.selectable === 'single') {
			// Single select - toggle or replace
			if (this.selectedIds.has(String(rowId))) {
				this._deselectRow(rowId);
			} else {
				this._clearSelection();
				this._selectRow(rowId, rowIndex, false);
			}
		} else if (this.config.selectable === 'multi') {
			// Multi select with modifiers
			if (e.ctrlKey || e.metaKey) {
				// Ctrl+click - toggle
				if (this.selectedIds.has(String(rowId))) {
					this._deselectRow(rowId);
				} else {
					this._selectRow(rowId, rowIndex, false);
				}
			} else if (e.shiftKey) {
				// Shift+click - range select
				this._selectRow(rowId, rowIndex, true);
			} else {
				// Click - replace selection
				this._clearSelection();
				this._selectRow(rowId, rowIndex, false);
			}
		}
	};

	/**
	 * Handle select-all checkbox
	 */
	TableInstance.prototype._handleSelectAll = function(checked) {
		var self = this;

		if (checked) {
			// Select all visible rows
			this.displayData.forEach(function(row) {
				if (self._rowKey(row) !== undefined) {
					self.selectedIds.add(String(self._rowKey(row)));
				}
			});
		} else {
			// Deselect all
			this.selectedIds.clear();
		}

		this._updateSelectionUI();
		this._emitSelectionChange();
	};

	/**
	 * Select a row
	 */
	TableInstance.prototype._selectRow = function(rowId, rowIndex, shiftSelect) {
		var self = this;

		if (shiftSelect && this.lastSelectedIndex !== -1 && this.config.selectable === 'multi') {
			// Range selection
			var start = Math.min(this.lastSelectedIndex, rowIndex);
			var end = Math.max(this.lastSelectedIndex, rowIndex);

			for (var i = start; i <= end; i++) {
				var row = this.displayData[i];
				if (row && this._rowKey(row) !== undefined) {
					this.selectedIds.add(String(this._rowKey(row)));
				}
			}
		} else {
			this.selectedIds.add(String(rowId));
		}

		this.lastSelectedIndex = rowIndex;
		this._updateSelectionUI();
		this._emitSelectionChange();
	};

	/**
	 * Deselect a row
	 */
	TableInstance.prototype._deselectRow = function(rowId) {
		this.selectedIds.delete(String(rowId));
		this._updateSelectionUI();
		this._emitSelectionChange();
	};

	/**
	 * Clear all selection
	 */
	TableInstance.prototype._clearSelection = function() {
		this.selectedIds.clear();
		this.lastSelectedIndex = -1;
		this._updateSelectionUI();
		this._emitSelectionChange();
	};

	/**
	 * Update selection UI (checkboxes and row classes)
	 */
	TableInstance.prototype._updateSelectionUI = function() {
		var self = this;
		if (!this.tbody || !this.tbody.el) return;

		// Update rows
		var rows = this.tbody.el.querySelectorAll('.tabla-row');
		for (var i = 0; i < rows.length; i++) {
			var row = rows[i];
			var rowId = row.getAttribute('data-id');
			var selected = self.selectedIds.has(String(rowId));

			if (selected) {
				row.classList.add('tabla-row-selected');
				row.setAttribute('aria-selected', 'true');
			} else {
				row.classList.remove('tabla-row-selected');
				row.setAttribute('aria-selected', 'false');
			}

			// Update checkbox if present
			var checkbox = row.querySelector('.tabla-select-row');
			if (checkbox) {
				checkbox.checked = selected;
			}
		}

		// Update select-all checkbox
		if (this.thead && this.thead.el) {
			var selectAll = this.thead.el.querySelector('.tabla-select-all');
			if (selectAll) {
				var allSelected = this.displayData.length > 0 &&
					this.displayData.every(function(row) {
						return self.selectedIds.has(String(self._rowKey(row)));
					});
				var someSelected = this.selectedIds.size > 0;

				selectAll.checked = allSelected;
				selectAll.indeterminate = someSelected && !allSelected;
			}
		}
	};

	/**
	 * Generic event emitter
	 * Fires both custom DOM events and Bus
	 * @param {string} eventName - Event name (without 'tabla:' prefix)
	 * @param {Object} detail - Event data
	 */
	TableInstance.prototype._emit = function(eventName, detail) {
		var self = this;
		var fullEventName = 'tabla:' + eventName;

		// The table-wide event
		if (Bus) {
			Bus.emit(fullEventName, Object.assign({ table: this, id: this.id }, detail || {}));
		}

		// Fire DOM custom event (uses dot notation: tabla.eventName)
		if (this.wrapper && this.wrapper.el) {
			var event = new CustomEvent('tabla.' + eventName, {
				bubbles: true,
				detail: Object.assign({ table: this }, detail || {})
			});
			this.wrapper.el.dispatchEvent(event);
		}

		// Fire callback if configured (on + PascalCase event name)
		var callbackName = 'on' + eventName.charAt(0).toUpperCase() + eventName.slice(1);
		if (typeof this.config[callbackName] === 'function') {
			this.config[callbackName](detail, this);
		}
	};

	/**
	 * Emit selection change event
	 */
	TableInstance.prototype._emitSelectionChange = function() {
		var self = this;

		// Get selected rows data
		var selectedData = this.data.filter(function(row) {
			return self.selectedIds.has(String(self._rowKey(row)));
		});

		var selectedIds = Array.from(this.selectedIds);

		// Fire callback
		if (typeof this.config.onSelect === 'function') {
			this.config.onSelect(selectedData, selectedIds);
		}

		// Fire DOM event
		if (this.wrapper && this.wrapper.el) {
			var event = new CustomEvent('tabla.select', {
				detail: {
					selected: selectedData,
					ids: selectedIds
				}
			});
			this.wrapper.el.dispatchEvent(event);
		}

		// Announce selection change for screen readers
		this._announceSelectionChange();
	};

	/**
	 * Add responsive control column for expand/collapse
	 * This column shows a +/- button to reveal hidden columns on small screens
	 */
	TableInstance.prototype._addResponsiveControlColumn = function() {
		// Only add if responsive is enabled
		if (!this.config.responsive) return;

		var self = this;

		var controlColumn = {
			index: 0,
			data: null,
			title: '',
			name: '_control',
			className: 'tabla-control-cell',
			orderable: false,
			searchable: false,
			visible: true,
			width: '30px',
			responsivePriority: 0,  // Always visible (lowest = most important)
			render: function(data, type, row, meta) {
				return '<button class="tabla-control-btn" aria-label="' + escapeHtml(translate('table.showDetails', 'Show details')) + '" aria-expanded="false">' +
					iconHtml('plus') + '</button>';
			}
		};

		// Insert at beginning
		this.columns.unshift(controlColumn);

		// Reindex all columns
		for (var i = 0; i < this.columns.length; i++) {
			this.columns[i].index = i;
		}

		if (this.config.debug) {
			console.log('[Tabla] Added responsive control column');
		}
	};

	/**
	 * Add checkbox column for multi-selection
	 */
	TableInstance.prototype._addCheckboxColumn = function() {
		if (this.config.debug) {
			console.log('[Tabla] _addCheckboxColumn check, selectable:', this.config.selectable);
		}
		if (this.config.selectable !== 'multi') return;

		var self = this;

		// Insert checkbox column at beginning (after control column if present)
		var insertIndex = this.config.responsive ? 1 : 0;

		var checkboxColumn = {
			index: insertIndex,
			data: null,
			title: '',
			name: '_select',
			className: 'tabla-select-cell',
			orderable: false,
			searchable: false,
			visible: true,
			width: '40px',
			responsivePriority: 1,
			headerRender: function() {
				return '<input type="checkbox" class="tabla-select-all" aria-label="' + escapeHtml(translate('table.selectAll', 'Select all rows')) + '">';
			},
			render: function(data, type, row, meta) {
				var checked = self.selectedIds.has(String(self._rowKey(row))) ? 'checked' : '';
				return '<input type="checkbox" class="tabla-select-row" aria-label="' + escapeHtml(translate('table.selectRow', 'Select row')) + '" ' + checked + '>';
			}
		};

		this.columns.splice(insertIndex, 0, checkboxColumn);

		// Reindex all columns
		for (var i = 0; i < this.columns.length; i++) {
			this.columns[i].index = i;
		}
	};

	/**
	 * Handle keyboard navigation and selection
	 */
	TableInstance.prototype._handleKeyDown = function(e) {
		if (this.config.selectable === 'none') return;
		if (!this.tbody || !this.tbody.el) return;

		var focusedRow = this.tbody.el.querySelector('.tabla-row:focus, .tabla-row.tabla-row-focused');
		if (!focusedRow) return;

		var rowIndex = parseInt(focusedRow.getAttribute('data-row-index'), 10);
		var rowId = focusedRow.getAttribute('data-id');

		// Space - toggle selection
		if (e.key === ' ' || e.key === 'Space') {
			e.preventDefault();
			this.toggleSelect(rowId);
			return;
		}

		// Ctrl+A - select all
		if ((e.ctrlKey || e.metaKey) && e.key === 'a') {
			e.preventDefault();
			this.selectAll();
			return;
		}

		// Arrow navigation
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			this._focusRow(rowIndex + 1, e.shiftKey);
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			this._focusRow(rowIndex - 1, e.shiftKey);
		}
	};

	/**
	 * Focus a row by index
	 */
	TableInstance.prototype._focusRow = function(index, extendSelection) {
		if (index < 0 || index >= this.displayData.length) return;
		if (!this.tbody || !this.tbody.el) return;

		var rows = this.tbody.el.querySelectorAll('.tabla-row');
		var targetRow = rows[index];
		if (!targetRow) return;

		// Remove focus from current
		var current = this.tbody.el.querySelector('.tabla-row-focused');
		if (current) {
			current.classList.remove('tabla-row-focused');
			current.setAttribute('tabindex', '-1');
		}

		// Add focus to target
		targetRow.classList.add('tabla-row-focused');
		targetRow.setAttribute('tabindex', '0');
		targetRow.focus();

		// Extend selection if shift held
		if (extendSelection && this.config.selectable === 'multi') {
			var rowId = targetRow.getAttribute('data-id');
			this._selectRow(rowId, index, true);
		}
	};

	// =========================================================================
	// Context Menu
	// =========================================================================

	/**
	 * Initialize Context Menu integration
	 */
	TableInstance.prototype._initContextMenu = function() {
		var config = this.config.contextMenu;
		if (!config || !config.enabled) return;
		if (!adapters.contextMenu) {
			if (this.config.debug) {
				logWarn('[Tabla] adapters.contextMenu required for context menus');
			}
			return;
		}

		// Store config
		this._contextMenuConfig = config;
		this._activeContextMenu = null;

		// Bind row context menu
		this._bindRowContextMenu();

		// Bind header context menu
		if (config.headerMenu && config.headerMenu.enabled) {
			this._bindHeaderContextMenu();
		}
	};

	/**
	 * Bind context menu to table rows
	 */
	TableInstance.prototype._bindRowContextMenu = function() {
		var self = this;
		var config = this._contextMenuConfig;

		if (!this.tbody || !this.tbody.el) return;

		var contextMenuHandler = function(e) {
			var row = e.target.closest('.tabla-row');
			if (!row) return;

			var rowId = row.getAttribute('data-id');
			if (!rowId) return;

			e.preventDefault();

			var rowData = self._getRowDataById(rowId);
			if (!rowData) return;

			// Select row if not already selected (unless disabled)
			if (config.selectOnContextMenu !== false) {
				if (!self.selectedIds.has(String(rowId))) {
					if (!e.ctrlKey && !e.metaKey) {
						self._clearSelection();
					}
					var rowIndex = parseInt(row.getAttribute('data-row-index'), 10);
					self._selectRow(rowId, rowIndex, false);
				}
			}

			// Mark row as context menu active
			self._setContextMenuActiveRow(row);

			var selectedRows = self.getSelectedData();

			// Build menu items
			var items = self._buildContextMenuItems(rowData, selectedRows);

			// Open context menu
			self._openContextMenu(e.clientX, e.clientY, items, rowData, selectedRows);
		};

		this.tbody.el.addEventListener('contextmenu', contextMenuHandler);

		// A long press opens the menu on a touch screen that sends no contextmenu event.
		// A finger that moves is scrolling, and one that lifts early is tapping.
		var pressTimer = null;
		var pressPoint = null;
		var cancelPress = function() {
			clearTimeout(pressTimer);
			pressTimer = null;
		};
		var onTouchStart = function(e) {
			cancelPress();
			if (!e.touches || e.touches.length !== 1) return;
			var target = e.target;
			pressPoint = { x: e.touches[0].clientX, y: e.touches[0].clientY };
			pressTimer = setTimeout(function() {
				pressTimer = null;
				if (self.isDestroyed || self._activeContextMenu) return;
				self._contextMenuFromTouch = true;
				contextMenuHandler({
					target: target,
					clientX: pressPoint.x,
					clientY: pressPoint.y,
					ctrlKey: false,
					metaKey: false,
					preventDefault: function() {}
				});
				self._contextMenuFromTouch = false;
			}, config.longPressDelay || 550);
		};
		var onTouchMove = function(e) {
			if (!pressTimer || !e.touches || !e.touches[0]) return;
			if (Math.abs(e.touches[0].clientX - pressPoint.x) > 10 || Math.abs(e.touches[0].clientY - pressPoint.y) > 10) {
				cancelPress();
			}
		};
		var passive = { passive: true };
		this.tbody.el.addEventListener('touchstart', onTouchStart, passive);
		this.tbody.el.addEventListener('touchmove', onTouchMove, passive);
		this.tbody.el.addEventListener('touchend', cancelPress, passive);
		this.tbody.el.addEventListener('touchcancel', cancelPress, passive);

		this._cleanups.push(function() {
			cancelPress();
			if (self.tbody && self.tbody.el) {
				self.tbody.el.removeEventListener('contextmenu', contextMenuHandler);
				self.tbody.el.removeEventListener('touchstart', onTouchStart, passive);
				self.tbody.el.removeEventListener('touchmove', onTouchMove, passive);
				self.tbody.el.removeEventListener('touchend', cancelPress, passive);
				self.tbody.el.removeEventListener('touchcancel', cancelPress, passive);
			}
		});

		// Keyboard support: Shift+F10 for context menu
		this._bindContextMenuKeyboard();
	};

	/**
	 * Bind the keyboard shortcut of the context menu
	 */
	TableInstance.prototype._bindContextMenuKeyboard = function() {
		var self = this;
		var tableScope = 'tabla-' + this.instanceId;

		// Handler for opening context menu via keyboard
		var openContextMenuViaKeyboard = function() {
			// Find the focused row - prioritize keyboard focus over selection
			var focusedRow = self.tbody.el.querySelector('.tabla-row-focused');
			if (!focusedRow) {
				// Try native :focus
				focusedRow = self.tbody.el.querySelector('.tabla-row:focus');
			}
			if (!focusedRow) {
				// Fallback to row at _focusedCell.row
				var rows = self.tbody.el.querySelectorAll('tr:not(.tabla-details-row)');
				if (self._focusedCell && self._focusedCell.row >= 0 && self._focusedCell.row < rows.length) {
					focusedRow = rows[self._focusedCell.row];
				}
			}
			if (!focusedRow) {
				// Last resort: first row
				focusedRow = self.tbody.el.querySelector('.tabla-row[data-id]');
			}
			if (focusedRow) {
				var rowId = focusedRow.getAttribute('data-id');
				var rowData = self._getRowDataById(rowId);
				if (rowData) {
					self._setContextMenuActiveRow(focusedRow);
					var selectedRows = self.getSelectedData();
					var items = self._buildContextMenuItems(rowData, selectedRows);
					// Position near the row
					var rect = focusedRow.getBoundingClientRect();
					self._openContextMenu(rect.left + 50, rect.top + rect.height / 2, items, rowData, selectedRows);
				}
			}
		};

		// The page's shortcut registry when one is handed over
		if (adapters.keyboard) {
			// Register Shift+F10 for context menu (global scope, but checks table focus)
			var unregisterShiftF10 = adapters.keyboard.register({
				key: 'f10',
				shift: true,
				handler: function() {
					// Only trigger if focus is within this table
					var activeElement = document.activeElement;
					if (self.wrapper && self.wrapper.el && self.wrapper.el.contains(activeElement)) {
						openContextMenuViaKeyboard();
						return true;  // Handled
					}
					return false;  // Let other handlers try
				},
				scope: 'global',
				description: translate('table.contextMenu', 'Open table context menu'),
				group: translate('table.group', 'Table'),
				allowInInput: false
			});

			this._cleanups.push(unregisterShiftF10);

			// Register table as a focus region for F6 navigation
			if (adapters.focusManager && adapters.focusManager.registerRegion) {
				adapters.focusManager.registerRegion({
					name: 'table-' + this.instanceId,
					element: this.wrapper.el,
					order: 50  // Middle priority
				});
			}
		} else {
			// Fallback: native keydown listener
			var keyboardContextMenuHandler = function(e) {
				// Shift+F10 or ContextMenu key (keyCode 93)
				if ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu' || e.keyCode === 93) {
					e.preventDefault();
					openContextMenuViaKeyboard();
				}
			};

			this.tbody.el.addEventListener('keydown', keyboardContextMenuHandler);
			this._cleanups.push(function() {
				if (self.tbody && self.tbody.el) {
					self.tbody.el.removeEventListener('keydown', keyboardContextMenuHandler);
				}
			});
		}
	};

	/**
	 * Build context menu items
	 */
	TableInstance.prototype._buildContextMenuItems = function(row, selectedRows) {
		var config = this._contextMenuConfig;
		var items = [];
		var self = this;
		var itemIndex = 0;

		// Static items
		if (config.items && config.items.length) {
			for (var i = 0; i < config.items.length; i++) {
				items.push(self._processMenuItem(config.items[i], row, selectedRows, itemIndex++));
			}
		}

		// ActionRegistry items
		if (config.actionRegistry && adapters.actionRegistry) {
			var registryItems = adapters.actionRegistry.getActions(config.actionRegistry, {
				row: row,
				selectedRows: selectedRows,
				table: self
			});

			if (registryItems && registryItems.length) {
				if (items.length) {
					items.push({ type: 'divider', divider: true });
					itemIndex++;
				}
				for (var j = 0; j < registryItems.length; j++) {
					items.push(self._processMenuItem(registryItems[j], row, selectedRows, itemIndex++));
				}
			}
		}

		// Dynamic items
		if (typeof config.dynamicItems === 'function') {
			var dynamicItems = config.dynamicItems(row, selectedRows, self);
			if (dynamicItems && dynamicItems.length) {
				for (var k = 0; k < dynamicItems.length; k++) {
					items.push(self._processMenuItem(dynamicItems[k], row, selectedRows, itemIndex++));
				}
			}
		}

		return items;
	};

	/**
	 * Process menu item - resolve enabled state, etc.
	 */
	TableInstance.prototype._processMenuItem = function(item, row, selectedRows, index) {
		var self = this;

		if (item.type === 'divider') {
			return { type: 'divider', divider: true };
		}

		var processed = {
			id: item.id || ('table-menu-item-' + (index || 0)),
			label: item.label,
			icon: item.icon,
			className: item.className,
			disabled: false
		};

		// Check enabled state
		if (typeof item.enabled === 'function') {
			processed.disabled = !item.enabled(row, selectedRows, self);
		} else if (item.enabled === false) {
			processed.disabled = true;
		}

		// Wrap action with row context
		if (typeof item.action === 'function') {
			processed.action = function() {
				item.action(row, self, selectedRows);
			};
		}

		// Process submenu
		if (item.submenu && item.submenu.length) {
			processed.submenu = [];
			for (var i = 0; i < item.submenu.length; i++) {
				processed.submenu.push(self._processMenuItem(item.submenu[i], row, selectedRows, i));
			}
		}

		return processed;
	};

	/**
	 * Open context menu at position
	 */
	TableInstance.prototype._openContextMenu = function(x, y, items, row, selectedRows) {
		var self = this;
		var config = this._contextMenuConfig;

		// Close existing menu
		if (this._activeContextMenu) {
			adapters.contextMenu.hide();
		}

		// Callback
		if (typeof config.onOpen === 'function') {
			config.onOpen(row, items);
		}

		// Show menu - adapters.contextMenu.show(x, y, options)
		adapters.contextMenu.show(x, y, {
			items: items,
			className: 'tabla-context-menu',
			// the finger that opened it is still down: its lift is not a press elsewhere
			graceMs: this._contextMenuFromTouch ? 500 : 0,
			onSelect: function(itemId, targetElement, event) {
				// Find the item by id and call its action
				var selectedItem = null;
				for (var i = 0; i < items.length; i++) {
					// Skip dividers
					if (items[i].divider || items[i].type === 'divider') continue;
					
					// Match by id
					if (items[i].id === itemId) {
						selectedItem = items[i];
						break;
					}
				}
				
				// Call the item's action if it has one
				if (selectedItem && typeof selectedItem.action === 'function') {
					selectedItem.action();
				}
				
				// Also call config onSelect if defined
				if (typeof config.onSelect === 'function') {
					config.onSelect(itemId, row, selectedRows);
				}
			},
			onHide: function() {
				self._clearContextMenuActiveRow();
				self._activeContextMenu = null;
				if (typeof config.onClose === 'function') {
					config.onClose();
				}
			}
		});
		
		this._activeContextMenu = true;
	};

	/**
	 * Set active row styling for context menu
	 */
	TableInstance.prototype._setContextMenuActiveRow = function(row) {
		this._clearContextMenuActiveRow();
		if (row) {
			row.classList.add('tabla-context-menu-active');
		}
	};

	/**
	 * Clear active row styling
	 */
	TableInstance.prototype._clearContextMenuActiveRow = function() {
		if (!this.tbody || !this.tbody.el) return;
		var activeRow = this.tbody.el.querySelector('.tabla-context-menu-active');
		if (activeRow) {
			activeRow.classList.remove('tabla-context-menu-active');
		}
	};

	/**
	 * Bind context menu to header cells
	 */
	TableInstance.prototype._bindHeaderContextMenu = function() {
		var self = this;
		var config = this._contextMenuConfig.headerMenu;

		if (!this.thead || !this.thead.el) return;

		var headerContextMenuHandler = function(e) {
			var th = e.target.closest('th');
			if (!th) return;

			e.preventDefault();

			var columnIndex = parseInt(th.getAttribute('data-column-index'), 10);
			if (isNaN(columnIndex)) return;

			var column = self.columns[columnIndex];
			if (!column) return;

			var items = self._buildHeaderMenuItems(column, config.items || []);

			adapters.contextMenu.show({
				x: e.clientX,
				y: e.clientY,
				items: items,
				className: 'tabla-context-menu',
				onSelect: function(itemId) {
					self._handleHeaderMenuAction(itemId, column);
				}
			});
		};

		this.thead.el.addEventListener('contextmenu', headerContextMenuHandler);
		this._cleanups.push(function() {
			if (self.thead && self.thead.el) {
				self.thead.el.removeEventListener('contextmenu', headerContextMenuHandler);
			}
		});
	};

	/**
	 * Build header context menu items
	 */
	TableInstance.prototype._buildHeaderMenuItems = function(column, baseItems) {
		var items = [];

		for (var i = 0; i < baseItems.length; i++) {
			var item = baseItems[i];
			if (item.type === 'divider') {
				items.push(item);
				continue;
			}

			var processed = {
				id: item.id,
				label: item.label,
				icon: item.icon,
				disabled: false
			};

			// Disable sort options if column not sortable
			if ((item.id === 'sort-asc' || item.id === 'sort-desc') && column.orderable === false) {
				processed.disabled = true;
			}

			items.push(processed);
		}

		return items;
	};

	/**
	 * Handle header menu action
	 */
	TableInstance.prototype._handleHeaderMenuAction = function(itemId, column) {
		switch (itemId) {
			case 'sort-asc':
				this.order([[column.index, 'asc']]);
				break;
			case 'sort-desc':
				this.order([[column.index, 'desc']]);
				break;
			case 'hide-column':
				// Column visibility
				if (this.config.debug) {
					console.log('[Tabla] Hide column:', column.data);
				}
				break;
			case 'column-settings':
				// Column settings
				if (this.config.debug) {
					console.log('[Tabla] Column settings:', column.data);
				}
				break;
		}
	};

	/**
	 * Get row data by ID
	 */
	TableInstance.prototype._getRowDataById = function(id) {
		for (var i = 0; i < this.data.length; i++) {
			if (String(this._rowKey(this.data[i])) === String(id)) {
				return this.data[i];
			}
		}
		return null;
	};

	// =========================================================================
	// Filters
	// =========================================================================

	/**
	 * Initialize all filters
	 */
	TableInstance.prototype._initFilters = function() {
		if (!this.config.filters) return;

		var filters = this.config.filters;

		// Date range filter
		if (filters.dateRange && filters.dateRange.enabled) {
			this._initDateRangeFilter(filters.dateRange);
		}

		// Client filter
		if (filters.client && filters.client.enabled) {
			this._initClientFilter(filters.client);
		}

		// Custom filters
		if (filters.custom && filters.custom.length > 0) {
			var self = this;
			for (var i = 0; i < filters.custom.length; i++) {
				self._initCustomFilter(filters.custom[i]);
			}
		}
	};

	/**
	 * Initialize date range filter
	 */
	TableInstance.prototype._initDateRangeFilter = function(config) {
		var self = this;

		var pickerEl = typeof config.selector === 'string'
			? document.querySelector(config.selector)
			: config.selector;

		var columnEl = config.columnSelector
			? document.querySelector(config.columnSelector)
			: null;

		if (!pickerEl) {
			if (this.config.debug) {
				logWarn('[Tabla] Date range picker element not found:', config.selector);
			}
			return;
		}

		// The column select: a plain select, or the page's combo box over it
		if (columnEl && config.columns && config.columns.length) {
			for (var i = 0; i < config.columns.length; i++) {
				var col = config.columns[i];
				var option = document.createElement('option');
				option.value = col.value;
				option.textContent = col.label;
				if (col.selected) option.selected = true;
				columnEl.appendChild(option);
			}

			if (adapters.comboBox) {
				adapters.comboBox.init(columnEl, {
					searchable: false,
					clearable: false,
					width: '150px'
				});
			}

			var onColumnChange = function() {
				self._applyDateRangeFilter();
			};
			columnEl.addEventListener('change', onColumnChange);
			this._cleanups.push(function() {
				columnEl.removeEventListener('change', onColumnChange);
			});
		}

		// Calculate default range
		var defaultRange = this._getDefaultDateRange(config.defaultRange || 'last7days');

		var onRangeChange = function() {
			self._applyDateRangeFilter();
		};

		// The page's date picker, or two date and time inputs
		if (adapters.datePicker) {
			this._dateRangePicker = adapters.datePicker.create(pickerEl, {
				mode: 'range',
				timePicker: true,
				timePicker24Hour: true,
				format: 'YYYY-MM-DD HH:mm',
				ranges: true,
				opens: 'left',
				autoApply: false,
				onChange: onRangeChange
			});
			pickerEl.addEventListener('change', onRangeChange);
			this._cleanups.push(function() {
				pickerEl.removeEventListener('change', onRangeChange);
			});
		} else {
			this._dateRangePicker = this._createDateRangeInputs(pickerEl, onRangeChange);
		}

		// Set initial range
		if (this._dateRangePicker && this._dateRangePicker.setRange) {
			this._dateRangePicker.setRange(defaultRange.start, defaultRange.end);
		}

		// Store config for initial apply
		this._dateRangeConfig = config;

		// Apply initial filter
		this._applyDateRangeFilter();
	};

	/**
	 * A from and a to input, drawn into the host element (after it, when it is an input)
	 * @param {HTMLElement} host
	 * @param {Function} onChange
	 * @returns {{ getRange: Function, setRange: Function, destroy: Function }}
	 */
	TableInstance.prototype._createDateRangeInputs = function(host, onChange) {
		var self = this;
		var pad = function(n) { return n < 10 ? '0' + n : String(n); };
		var toValue = function(date) {
			if (!date) return '';
			return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
				'T' + pad(date.getHours()) + ':' + pad(date.getMinutes());
		};
		var toDate = function(value) {
			if (!value) return null;
			var date = new Date(value);
			return isNaN(date.getTime()) ? null : date;
		};

		var box = D.create('span').classAdd('tabla-date-range');
		var from = D.create('input')
			.attr('type', 'datetime-local')
			.classAdd('tabla-input', 'tabla-date-range-from')
			.attr('aria-label', translate('table.dateFrom', 'From'));
		var to = D.create('input')
			.attr('type', 'datetime-local')
			.classAdd('tabla-input', 'tabla-date-range-to')
			.attr('aria-label', translate('table.dateTo', 'To'));
		box.append(from, D.create('span').classAdd('tabla-date-range-sep').attr('aria-hidden', 'true').text('\u2013'), to);

		if (host.tagName === 'INPUT') {
			host.parentNode.insertBefore(box.el, host.nextSibling);
			host.hidden = true;
		} else {
			host.appendChild(box.el);
		}

		from.on('change', onChange);
		to.on('change', onChange);

		var control = {
			getRange: function() {
				return { start: toDate(from.el.value), end: toDate(to.el.value) };
			},
			setRange: function(start, end) {
				from.el.value = toValue(start);
				to.el.value = toValue(end);
			},
			destroy: function() {
				from.off('change', onChange);
				to.off('change', onChange);
				box.remove();
				if (host.tagName === 'INPUT') { host.hidden = false; }
			}
		};

		this._cleanups.push(function() {
			control.destroy();
			self._dateRangePicker = null;
		});

		return control;
	};

	/**
	 * Get default date range by name
	 */
	TableInstance.prototype._getDefaultDateRange = function(rangeName) {
		var now = new Date();
		var start = new Date();
		var end = new Date();

		switch (rangeName) {
			case 'today':
				start.setHours(0, 0, 0, 0);
				end.setHours(23, 59, 59, 999);
				break;
			case 'yesterday':
				start.setDate(start.getDate() - 1);
				start.setHours(0, 0, 0, 0);
				end.setDate(end.getDate() - 1);
				end.setHours(23, 59, 59, 999);
				break;
			case 'last7days':
				start.setDate(start.getDate() - 6);
				start.setHours(0, 0, 0, 0);
				end.setHours(23, 59, 59, 999);
				break;
			case 'last30days':
				start.setDate(start.getDate() - 29);
				start.setHours(0, 0, 0, 0);
				end.setHours(23, 59, 59, 999);
				break;
			case 'thisMonth':
				start.setDate(1);
				start.setHours(0, 0, 0, 0);
				break;
			case 'allTime':
			default:
				start.setFullYear(start.getFullYear() - 10);
				break;
		}

		return { start: start, end: end };
	};

	/**
	 * Apply date range filter to extraAjaxData
	 */
	TableInstance.prototype._applyDateRangeFilter = function() {
		if (!this._dateRangeConfig) return;

		var config = this._dateRangeConfig;
		var range = null;

		// Get range from picker if available
		if (this._dateRangePicker && this._dateRangePicker.getRange) {
			range = this._dateRangePicker.getRange();
		}

		// Get column from selector
		var columnEl = config.columnSelector
			? document.querySelector(config.columnSelector)
			: null;
		var dateColumn = columnEl ? columnEl.value : (config.columns && config.columns[0] ? config.columns[0].value : 'created_at');

		// Ensure extraAjaxData exists
		if (!this.config.extraAjaxData) {
			this.config.extraAjaxData = {};
		}

		// Update extraAjaxData
		this.config.extraAjaxData.date_column = dateColumn;

		if (range && range.start && range.end) {
			this.config.extraAjaxData.date_from = this._formatDateTime(range.start);
			this.config.extraAjaxData.date_to = this._formatDateTime(range.end);
		}

		// Reload table (skip if not yet initialized)
		if (this.data && this.data.length >= 0) {
			this.currentPage = 1;
			this._loadData();
		}
	};

	/**
	 * Format date for server (YYYY-MM-DD HH:mm:ss)
	 */
	TableInstance.prototype._formatDateTime = function(date) {
		if (!date) return '';
		var pad = function(n) { return n < 10 ? '0' + n : n; };

		return date.getFullYear() + '-' +
			pad(date.getMonth() + 1) + '-' +
			pad(date.getDate()) + ' ' +
			pad(date.getHours()) + ':' +
			pad(date.getMinutes()) + ':' +
			pad(date.getSeconds());
	};

	/**
	 * Initialize client (entity) filter
	 */
	TableInstance.prototype._initClientFilter = function(config) {
		var self = this;

		var selectEl = typeof config.selector === 'string'
			? document.querySelector(config.selector)
			: config.selector;

		if (!selectEl) {
			if (this.config.debug) {
				logWarn('[Tabla] Client filter element not found:', config.selector);
			}
			return;
		}

		var mode = config.mode || 'multi';
		var placeholder = config.placeholder || translate('table.filterBy', 'Filter by {label}', { label: config.label || translate('table.client', 'Client') });

		// Store config
		this._clientFilterConfig = config;
		this._clientFilterEl = selectEl;

		var onChange = function() {
			self._applyClientFilter();
		};
		selectEl.addEventListener('change', onChange);
		this._cleanups.push(function() {
			selectEl.removeEventListener('change', onChange);
		});

		// No combo box handed over: the select itself, filled from options or the remote list
		if (!adapters.comboBox) {
			this._initPlainClientFilter(selectEl, config, mode, placeholder);
			return;
		}

		// What the combo box is asked for
		var comboConfig = {
			mode: mode,
			placeholder: placeholder,
			clearable: true,
			scrollTags: true
		};

		// Remote data configuration
		if (config.remote) {
			comboConfig.remote = {
				url: config.remote.url,
				searchParam: config.remote.searchParam || 'search',
				pageParam: config.remote.pageParam || 'page',
				delay: config.remote.delay || 250,
				transform: config.remote.transform,
				processResponse: config.remote.processResponse || function(data) {
					var key = null;
					for (var k in data) {
						if (data.hasOwnProperty(k) && Array.isArray(data[k])) {
							key = k;
							break;
						}
					}
					return {
						items: key ? data[key] : [],
						hasMore: data.page * data.limit < data.total
					};
				}
			};
		}

		adapters.comboBox.init(selectEl, comboConfig);
	};

	/**
	 * The client filter as a plain select
	 * @private
	 */
	TableInstance.prototype._initPlainClientFilter = function(selectEl, config, mode, placeholder) {
		var self = this;

		if (selectEl.tagName !== 'SELECT') {
			return;
		}

		selectEl.classList.add('tabla-select');
		if (!selectEl.getAttribute('aria-label') && !selectEl.id) {
			selectEl.setAttribute('aria-label', placeholder);
		}
		if (mode !== 'single') {
			selectEl.multiple = true;
		} else if (!selectEl.querySelector('option[value=""]')) {
			var blank = document.createElement('option');
			blank.value = '';
			blank.textContent = placeholder;
			selectEl.insertBefore(blank, selectEl.firstChild);
		}

		var fill = function(items) {
			(items || []).forEach(function(item) {
				var option = document.createElement('option');
				if (item !== null && typeof item === 'object') {
					option.value = item.id !== undefined ? item.id : item.value;
					option.textContent = item.name || item.label || item.text || option.value;
				} else {
					option.value = item;
					option.textContent = item;
				}
				selectEl.appendChild(option);
			});
		};

		if (Array.isArray(config.options)) {
			fill(config.options);
		}

		if (config.remote && config.remote.url) {
			fetch(config.remote.url, { headers: { 'Accept': 'application/json' } })
				.then(function(response) { return response.json(); })
				.then(function(data) {
					if (self.isDestroyed) return;
					var processed = typeof config.remote.processResponse === 'function'
						? config.remote.processResponse(data)
						: null;
					var items = processed ? processed.items : (Array.isArray(data) ? data : null);
					if (!items) {
						for (var k in data) {
							if (own(data, k) && Array.isArray(data[k])) {
								items = data[k];
								break;
							}
						}
					}
					fill(typeof config.remote.transform === 'function' ? (items || []).map(config.remote.transform) : items);
				})
				.catch(function(err) {
					logWarn('[Tabla] Client filter list failed to load:', err);
				});
		}
	};

	/**
	 * What a filter select holds: the page's combo box is asked, else the select is read
	 * @param {HTMLElement} element
	 * @returns {Array}
	 * @private
	 */
	TableInstance.prototype._selectValues = function(element) {
		var instance = adapters.comboBox && adapters.comboBox.getInstance ? adapters.comboBox.getInstance(element) : null;
		if (instance && typeof instance.getValue === 'function') {
			var held = instance.getValue();
			return Array.isArray(held) ? held : (held === null || held === undefined || held === '' ? [] : [held]);
		}
		if (!element || element.tagName !== 'SELECT') {
			return [];
		}
		if (element.multiple) {
			return Array.prototype.filter.call(element.options, function(option) {
				return option.selected && option.value !== '';
			}).map(function(option) { return option.value; });
		}
		return element.value === '' ? [] : [element.value];
	};

	/**
	 * Apply client filter to extraAjaxData
	 */
	TableInstance.prototype._applyClientFilter = function() {
		if (!this._clientFilterConfig || !this._clientFilterEl) return;

		var config = this._clientFilterConfig;
		var paramName = config.paramName || 'client_id';

		var selected = this._selectValues(this._clientFilterEl);

		// Ensure extraAjaxData exists
		if (!this.config.extraAjaxData) {
			this.config.extraAjaxData = {};
		}

		// Clear existing param
		delete this.config.extraAjaxData[paramName];

		// Set new value
		if (selected && selected.length > 0) {
			var ids = [];
			for (var i = 0; i < selected.length; i++) {
				var item = selected[i];
				var id = typeof item === 'object' ? item.id : item;
				if (id !== null && id !== '' && id !== undefined) {
					ids.push(id);
				}
			}

			if (ids.length > 0) {
				this.config.extraAjaxData[paramName] = ids;
			}
		}

		// Reload table
		this.currentPage = 1;
		this._loadData();
	};

	/**
	 * Initialize custom filter
	 */
	TableInstance.prototype._initCustomFilter = function(config) {
		var self = this;

		var element = typeof config.selector === 'string'
			? document.querySelector(config.selector)
			: config.selector;

		if (!element) {
			if (this.config.debug) {
				logWarn('[Tabla] Custom filter element not found:', config.selector);
			}
			return;
		}

		// A select is handed to the page's combo box when there is one
		if (element.tagName === 'SELECT' && adapters.comboBox) {
			var comboConfig = {
				mode: config.mode || 'single',
				searchable: config.searchable !== false,
				clearable: config.clearable !== false
			};

			if (config.remote) {
				comboConfig.remote = config.remote;
			}

			adapters.comboBox.init(element, comboConfig);
		}

		// Listen for changes
		var onChange = function() {
			self._applyCustomFilter(element, config);
		};
		element.addEventListener('change', onChange);
		this._cleanups.push(function() {
			element.removeEventListener('change', onChange);
		});

		// Store for reference
		if (!this._customFilters) {
			this._customFilters = [];
		}
		this._customFilters.push({ element: element, config: config });
	};

	/**
	 * Apply custom filter
	 */
	TableInstance.prototype._applyCustomFilter = function(element, config) {
		var paramName = config.paramName;
		if (!paramName) return;

		var value;

		// Get value based on element type
		if (element.tagName === 'SELECT') {
			var instance = adapters.comboBox && adapters.comboBox.getInstance ? adapters.comboBox.getInstance(element) : null;
			if (instance) {
				value = instance.getValue();
			} else if (element.multiple) {
				value = this._selectValues(element);
			} else {
				value = element.value;
			}
		} else if (element.tagName === 'INPUT') {
			if (element.type === 'checkbox') {
				value = element.checked ? (element.value || true) : null;
			} else {
				value = element.value;
			}
		}

		// Ensure extraAjaxData exists
		if (!this.config.extraAjaxData) {
			this.config.extraAjaxData = {};
		}

		// Clear or set param
		if (value === null || value === '' || (Array.isArray(value) && value.length === 0)) {
			delete this.config.extraAjaxData[paramName];
		} else {
			this.config.extraAjaxData[paramName] = value;
		}

		// Reload
		this.currentPage = 1;
		this._loadData();
	};

	// =========================================================================
	// Advanced Filter Methods
	// =========================================================================

	/**
	 * Initialize Advanced Filter integration
	 */
	TableInstance.prototype._initAdvancedFilter = function() {
		var config = this.config.advancedFilter;
		if (!config || !config.enabled) return;
		if (!adapters.advancedFilter) {
			logWarn('[Tabla] advancedFilter needs a filter builder: Tabla.use(\'advancedFilter\', { init: function(button, options) { ... } })');
			return;
		}

		var self = this;

		// Determine button element
		var buttonEl = config.buttonSelector
			? document.querySelector(config.buttonSelector)
			: null;

		// Create button if not provided
		if (!buttonEl && config.autoCreateButton !== false) {
			buttonEl = this._createAdvancedFilterButton();
		}

		if (!buttonEl) {
			logWarn('[Tabla] advancedFilter has no button to open from');
			return;
		}

		// Store button reference
		this._advancedFilterButton = buttonEl;

		// Create AdvancedFilter instance
		this._advancedFilter = adapters.advancedFilter.init(buttonEl, {
			context: config.context || this.config.tableName + '_filters',
			optionsEndpoint: config.optionsEndpoint || '/api/filter_options/' + this.config.tableName,
			savedFiltersEndpoint: config.savedFiltersEndpoint || '/api/saved_filters',
			dataTable: this,
			extraAjaxData: this.config.extraAjaxData,
			multiSelectFields: config.fields ? config.fields.multiSelect : [],
			rangeFields: config.fields ? config.fields.range : [],
			dateFields: config.fields ? config.fields.date : [],
			existingFilters: this.config.extraAjaxData,
			onApply: function(filterParams) {
				self._applyAdvancedFilters(filterParams);
			},
			onClear: function() {
				self._clearAdvancedFilters();
			}
		});

		// Chip container
		if (config.chipContainer) {
			this._filterChipContainer = typeof config.chipContainer === 'string'
				? document.querySelector(config.chipContainer)
				: config.chipContainer;
		}

		// URL persistence - check for hash on init
		if (config.urlPersistence !== false) {
			this._checkFilterHash();
		}
	};

	/**
	 * Create advanced filter button
	 */
	TableInstance.prototype._createAdvancedFilterButton = function() {
		var btn = D.create('button')
			.attr('type', 'button')
			.classAdd('tabla-btn')
			.classAdd('tabla-btn-outline')
			.classAdd('tabla-filter-btn')
			.append(iconEl('filter'))
			.append(D.create('span').text(' ' + translate('table.filters', 'Filters')));

		// Add to button container or header actions
		var headerActions = D.one(this.container).one('.tabla-header-actions');
		if (headerActions) {
			headerActions.prepend(btn);
		} else if (this._buttonContainer) {
			D.one(this._buttonContainer).append(btn);
		} else {
			D.one(this.container).prepend(btn);
		}

		return btn.el;
	};

	/**
	 * Apply advanced filters
	 */
	TableInstance.prototype._applyAdvancedFilters = function(filterParams) {
		var self = this;

		// Ensure extraAjaxData exists
		if (!this.config.extraAjaxData) {
			this.config.extraAjaxData = {};
		}

		// Merge with extraAjaxData
		Object.keys(filterParams).forEach(function(key) {
			var value = filterParams[key];
			if (value !== null && value !== '' && !(Array.isArray(value) && value.length === 0)) {
				self.config.extraAjaxData[key] = value;
			} else {
				delete self.config.extraAjaxData[key];
			}
		});

		// Update filter chips
		this._updateFilterChips(filterParams);

		// Update button badge
		this._updateAdvancedFilterBadge(filterParams);

		// Callback
		if (this.config.advancedFilter && typeof this.config.advancedFilter.onFilterChange === 'function') {
			this.config.advancedFilter.onFilterChange(filterParams);
		}

		// Emit event
		this._emit('advancedFilterChange', { filters: filterParams });

		// Reload
		this.currentPage = 1;
		this._loadData();
	};

	/**
	 * Clear advanced filters
	 */
	TableInstance.prototype._clearAdvancedFilters = function() {
		var self = this;
		var fields = this.config.advancedFilter && this.config.advancedFilter.fields;

		if (fields) {
			var allFields = [].concat(
				fields.multiSelect || [],
				fields.range || [],
				fields.date || []
			);

			allFields.forEach(function(field) {
				delete self.config.extraAjaxData[field];
				delete self.config.extraAjaxData[field + '_min'];
				delete self.config.extraAjaxData[field + '_max'];
				delete self.config.extraAjaxData[field + '_from'];
				delete self.config.extraAjaxData[field + '_to'];
			});
		}

		// Clear chips
		if (this._filterChipContainer) {
			this._filterChipContainer.innerHTML = '';
		}

		// Clear button badge
		this._updateAdvancedFilterBadge({});

		// Emit event
		this._emit('advancedFilterClear', {});

		// Reload
		this.currentPage = 1;
		this._loadData();
	};

	/**
	 * Update filter chips display
	 */
	TableInstance.prototype._updateFilterChips = function(filterParams) {
		if (!this._filterChipContainer) return;
		var self = this;

		// Clear existing chips
		this._filterChipContainer.innerHTML = '';

		// Create chip container
		var container = D.create('div').classAdd('tabla-filter-chips');

		var hasFilters = false;
		var filterKeys = Object.keys(filterParams);

		filterKeys.forEach(function(key) {
			var value = filterParams[key];
			if (value === null || value === '' || (Array.isArray(value) && value.length === 0)) {
				return;
			}

			// Skip range suffixes to avoid duplicates
			if (key.match(/_(min|max|from|to)$/)) return;

			hasFilters = true;

			var displayValue = Array.isArray(value) ? value.length + ' selected' : String(value);
			var displayKey = self._formatFieldName(key);

			var chip = D.create('span')
				.classAdd('tabla-filter-chip')
				.attr('data-filter-key', key)
				.append(D.create('span').classAdd('tabla-filter-chip-label').text(displayKey + ': '))
				.append(D.create('span').classAdd('tabla-filter-chip-value').text(displayValue))
				.append(
					D.create('button')
						.classAdd('tabla-filter-chip-remove')
						.attr('type', 'button')
						.attr('aria-label', translate('table.removeFilter', 'Remove {name} filter', { name: displayKey }))
						.append(iconEl('times'))
						.on('click', function() {
							self._removeFilterChip(key);
						})
				);

			container.append(chip);
		});

		if (hasFilters) {
			// Add clear all button
			var clearAllBtn = D.create('button')
				.classAdd('tabla-filter-chip-clear-all')
				.attr('type', 'button')
				.text(translate('table.clearAll', 'Clear All'))
				.on('click', function() {
					self._clearAdvancedFilters();
					if (self._advancedFilter) {
						self._advancedFilter.clearFilters();
					}
				});

			container.append(clearAllBtn);
		}

		D.one(this._filterChipContainer).append(container);
	};

	/**
	 * Remove a single filter chip
	 */
	TableInstance.prototype._removeFilterChip = function(key) {
		delete this.config.extraAjaxData[key];

		// Also remove related fields (for ranges)
		delete this.config.extraAjaxData[key + '_min'];
		delete this.config.extraAjaxData[key + '_max'];
		delete this.config.extraAjaxData[key + '_from'];
		delete this.config.extraAjaxData[key + '_to'];

		// Update AdvancedFilter UI
		if (this._advancedFilter && this._advancedFilter.removeFilter) {
			this._advancedFilter.removeFilter(key);
		}

		// Get remaining filter params
		var remainingParams = {};
		var self = this;
		if (this.config.advancedFilter && this.config.advancedFilter.fields) {
			var fields = this.config.advancedFilter.fields;
			var allFields = [].concat(
				fields.multiSelect || [],
				fields.range || [],
				fields.date || []
			);

			allFields.forEach(function(field) {
				if (self.config.extraAjaxData[field] !== undefined) {
					remainingParams[field] = self.config.extraAjaxData[field];
				}
			});
		}

		// Update chips
		this._updateFilterChips(remainingParams);

		// Update button badge
		this._updateAdvancedFilterBadge(remainingParams);

		// Reload
		this.currentPage = 1;
		this._loadData();
	};

	/**
	 * Update advanced filter button badge
	 */
	TableInstance.prototype._updateAdvancedFilterBadge = function(filterParams) {
		if (!this._advancedFilterButton) return;
		var btn = D.one(this._advancedFilterButton);

		// Remove existing badge
		var existingBadge = btn.one('.tabla-filter-badge');
		if (existingBadge) {
			existingBadge.remove();
		}

		// Count active filters
		var count = 0;
		Object.keys(filterParams).forEach(function(key) {
			var value = filterParams[key];
			if (value !== null && value !== '' && !(Array.isArray(value) && value.length === 0)) {
				// Skip suffixes
				if (!key.match(/_(min|max|from|to)$/)) {
					count++;
				}
			}
		});

		if (count > 0) {
			var badge = D.create('span')
				.classAdd('tabla-filter-badge')
				.text(String(count));
			btn.append(badge);
		}
	};

	/**
	 * Format field name for display
	 */
	TableInstance.prototype._formatFieldName = function(field) {
		return field
			.replace(/_id$/, '')
			.replace(/_/g, ' ')
			.replace(/\b\w/g, function(l) { return l.toUpperCase(); });
	};

	/**
	 * Check URL hash for filter state
	 */
	TableInstance.prototype._checkFilterHash = function() {
		var hash = window.location.hash;
		if (!hash || hash.indexOf('#filter=') !== 0) return;

		var filterData = hash.substring(8);
		try {
			var decoded = atob(filterData);
			var params = JSON.parse(decoded);

			if (this._advancedFilter && this._advancedFilter.loadFromParams) {
				this._advancedFilter.loadFromParams(params);
			} else {
				this._applyAdvancedFilters(params);
			}
		} catch (e) {
			logWarn('[Tabla] Failed to parse filter hash:', e);
		}
	};

	// =========================================================================
	// Column Profiles Methods
	// =========================================================================

	/**
	 * Initialize Column Profiles integration
	 */
	TableInstance.prototype._initColumnProfiles = function() {
		var config = this.config.columnProfiles;
		if (!config || !config.enabled) return;

		var self = this;
		this._columnProfiles = {
			profiles: [],
			activeProfile: null,
			storageKey: config.storageKey || this.config.tableName + '_column_profiles'
		};

		// Initialize column visibility state
		this._columnVisibility = {};
		this.config.columns.forEach(function(col) {
			self._columnVisibility[col.data] = col.visible !== false;
		});

		// Load saved profiles from storage
		this._loadSavedProfiles();

		// Add predefined profiles
		if (config.profiles && config.profiles.length) {
			config.profiles.forEach(function(profile) {
				self._addProfile(profile, true);
			});
		}

		// Create profile dropdown
		this._createProfileDropdown(config.buttonSelector);

		// Load default profile
		var defaultProfile = config.defaultProfile || 'Default';
		var saved = this._getLastUsedProfile();
		if (saved) {
			this._applyProfile(saved);
		} else {
			this._applyProfileByName(defaultProfile);
		}

		// Initialize server sync if enabled
		this._initProfileServerSync();
	};

	/**
	 * Load saved profiles from localStorage
	 */
	TableInstance.prototype._loadSavedProfiles = function() {
		var key = this._columnProfiles.storageKey;
		try {
			var saved = localStorage.getItem(key);
			if (saved) {
				var profiles = JSON.parse(saved);
				this._columnProfiles.profiles = profiles;
			}
		} catch (e) {
			logWarn('[Tabla] Failed to load saved profiles:', e);
		}
	};

	/**
	 * Save profiles to localStorage
	 */
	TableInstance.prototype._saveProfilesToStorage = function() {
		var key = this._columnProfiles.storageKey;
		try {
			var userProfiles = this._columnProfiles.profiles.filter(function(p) {
				return !p.predefined;
			});
			localStorage.setItem(key, JSON.stringify(userProfiles));
		} catch (e) {
			logWarn('[Tabla] Failed to save profiles:', e);
		}
	};

	/**
	 * Get last used profile name
	 */
	TableInstance.prototype._getLastUsedProfile = function() {
		try {
			var lastUsed = localStorage.getItem(this._columnProfiles.storageKey + '_active');
			if (lastUsed) {
				return this._columnProfiles.profiles.find(function(p) {
					return p.name === lastUsed;
				});
			}
		} catch (e) {}
		return null;
	};

	/**
	 * Save last used profile name
	 */
	TableInstance.prototype._saveLastUsedProfile = function(profileName) {
		try {
			localStorage.setItem(this._columnProfiles.storageKey + '_active', profileName);
		} catch (e) {}
	};

	/**
	 * Add a profile
	 */
	TableInstance.prototype._addProfile = function(profile, predefined) {
		var existing = this._columnProfiles.profiles.find(function(p) {
			return p.name === profile.name;
		});

		var profileData = {
			name: profile.name,
			description: profile.description || '',
			columns: profile.columns || null,
			columnWidths: profile.columnWidths || null,
			columnOrder: profile.columnOrder || null,
			predefined: !!predefined
		};

		if (existing) {
			existing.name = profileData.name;
			existing.description = profileData.description;
			existing.columns = profileData.columns;
			existing.columnWidths = profileData.columnWidths;
			existing.columnOrder = profileData.columnOrder;
			existing.predefined = profileData.predefined;
		} else {
			this._columnProfiles.profiles.push(profileData);
		}

		if (!predefined) {
			this._saveProfilesToStorage();
		}
	};

	/**
	 * Create profile dropdown UI
	 */
	TableInstance.prototype._createProfileDropdown = function(buttonSelector) {
		var self = this;

		// Find or create button
		var btn = buttonSelector
			? document.querySelector(buttonSelector)
			: null;

		if (!btn) {
			btn = D.create('button')
				.attr('type', 'button')
				.classAdd('tabla-btn')
				.classAdd('tabla-btn-outline')
				.classAdd('tabla-dropdown-toggle')
				.classAdd('tabla-profile-btn')
				.append(iconEl('columns'))
				.append(D.create('span').classAdd('tabla-profile-name').text(' ' + translate('table.columns', 'Columns')));

			// A page's own .tabla-header-actions takes the button, else the toolbar does
			var headerActions = D.one(this.container).one('.tabla-header-actions') ||
				(this.wrapper ? this.wrapper.one('.tabla-toolbar-right') : null) ||
				this.wrapper;
			var dropdown = D.create('div').classAdd('tabla-dropdown');
			dropdown.append(btn);
			if (headerActions) {
				headerActions.prepend(dropdown);
			}
			btn = btn.el;
			this._profileDropdown = dropdown.el;
		} else {
			// Wrap existing button in dropdown
			var wrapped = D.create('div').classAdd('tabla-dropdown');
			btn.parentNode.insertBefore(wrapped.el, btn);
			wrapped.el.appendChild(btn);
			this._profileDropdown = wrapped.el;
		}

		this._profileButton = btn;

		// Create dropdown menu
		var menu = D.create('ul')
			.classAdd('tabla-menu')
			.classAdd('tabla-profile-menu');

		this._profileMenu = menu.el;

		D.one(this._profileDropdown).append(menu);

		var profileControl = wireDropdown(this._profileButton, menu.el);
		this._profileMenuControl = profileControl;
		this._cleanups.push(function() { profileControl.destroy(); });

		// Rebuild menu
		this._rebuildProfileMenu();
	};

	/**
	 * Rebuild profile dropdown menu
	 */
	TableInstance.prototype._rebuildProfileMenu = function() {
		var self = this;
		var menu = D.one(this._profileMenu);

		menu.html('');

		// Profile list
		this._columnProfiles.profiles.forEach(function(profile) {
			var isActive = self._columnProfiles.activeProfile &&
				self._columnProfiles.activeProfile.name === profile.name;

			var item = D.create('li');
			var link = D.create('a')
				.classAdd('tabla-menu-item')
				.attr('href', '#')
				.on('click', function(e) {
					e.preventDefault();
					self._applyProfile(profile);
				});

			if (isActive) {
				link.classAdd('active');
				link.append(iconEl('check', 'tabla-gap-end'));
			}

			link.append(D.create('span').text(profile.name));

			if (profile.description) {
				link.append(
					D.create('small')
						.classAdd('tabla-block')
						.classAdd('tabla-muted')
						.text(profile.description)
				);
			}

			item.append(link);
			menu.append(item);
		});

		// Divider
		menu.append(D.create('li').append(D.create('hr').classAdd('tabla-menu-divider')));

		// Save current as profile
		menu.append(
			D.create('li').append(
				D.create('a')
					.classAdd('tabla-menu-item')
					.attr('href', '#')
					.append(iconEl('save', 'tabla-gap-end'))
					.append(D.create('span').text(translate('table.saveProfile', 'Save Current as Profile...')))
					.on('click', function(e) {
						e.preventDefault();
						self._showSaveProfileDialog();
					})
			)
		);

		// Manage profiles
		menu.append(
			D.create('li').append(
				D.create('a')
					.classAdd('tabla-menu-item')
					.attr('href', '#')
					.append(iconEl('cog', 'tabla-gap-end'))
					.append(D.create('span').text(translate('table.manageProfiles', 'Manage Profiles...')))
					.on('click', function(e) {
						e.preventDefault();
						self._showManageProfilesDialog();
					})
			)
		);

		// Column toggle section
		menu.append(D.create('li').append(D.create('hr').classAdd('tabla-menu-divider')));
		menu.append(
			D.create('li').append(
				D.create('h6')
					.classAdd('tabla-menu-header')
					.text(translate('table.toggleColumns', 'Toggle Columns'))
			)
		);

		// Column checkboxes
		this.config.columns.forEach(function(col) {
			if (col.data === '_select' || col.data === '_actions') return;

			var isVisible = self._isColumnVisible(col.data);

			var item = D.create('li');
			var link = D.create('a')
				.classAdd('tabla-menu-item')
				.classAdd('tabla-column-toggle')
				.attr('href', '#')
				.on('click', function(e) {
					e.preventDefault();
					e.stopPropagation();
					self.toggleColumn(col.data);
					self._rebuildProfileMenu();
				});

			var checkbox = D.create('input')
				.attr('type', 'checkbox')
				.classAdd('tabla-check')
				.classAdd('tabla-gap-end');

			if (isVisible) {
				checkbox.attr('checked', 'checked');
			}

			link.append(checkbox);
			link.append(D.create('span').text(col.title || col.data));

			item.append(link);
			menu.append(item);
		});
	};

	/**
	 * Apply a column profile
	 */
	TableInstance.prototype._applyProfile = function(profile) {
		var self = this;

		this._columnProfiles.activeProfile = profile;
		this._saveLastUsedProfile(profile.name);

		// Apply column visibility
		if (profile.columns) {
			this.config.columns.forEach(function(col) {
				if (col.data === '_select' || col.data === '_actions') return;
				var visible = profile.columns.indexOf(col.data) !== -1;
				self._setColumnVisible(col.data, visible);
			});
		} else {
			this.config.columns.forEach(function(col) {
				self._setColumnVisible(col.data, true);
			});
		}

		// Apply column widths
		if (profile.columnWidths) {
			Object.keys(profile.columnWidths).forEach(function(colData) {
				self._setColumnWidth(colData, profile.columnWidths[colData]);
			});
		}

		// Apply column order
		if (profile.columnOrder) {
			self._reorderColumns(profile.columnOrder);
		}

		// Update UI
		this._updateProfileButtonLabel(profile.name);
		this._rebuildProfileMenu();
		this._render();

		// Emit event
		this._emit('profileChange', { profile: profile });

		// Callback
		if (this.config.columnProfiles && typeof this.config.columnProfiles.onProfileChange === 'function') {
			this.config.columnProfiles.onProfileChange(profile);
		}
	};

	/**
	 * Apply profile by name
	 */
	TableInstance.prototype._applyProfileByName = function(name) {
		var profile = this._columnProfiles.profiles.find(function(p) {
			return p.name === name;
		});

		if (profile) {
			this._applyProfile(profile);
		}
	};

	/**
	 * Update profile button label
	 */
	TableInstance.prototype._updateProfileButtonLabel = function(profileName) {
		if (!this._profileButton) return;
		var nameSpan = D.one(this._profileButton).one('.tabla-profile-name');
		if (nameSpan) {
			nameSpan.text(' ' + profileName);
		}
	};

	/**
	 * Show save profile dialog
	 */
	TableInstance.prototype._showSaveProfileDialog = function() {
		var self = this;

		// Get current visible columns
		var visibleColumns = this.config.columns
			.filter(function(col) { return self._isColumnVisible(col.data); })
			.map(function(col) { return col.data; });

		// The page's modal when one is handed over, else the browser's prompt
		if (adapters.modal) {
			adapters.modal.prompt({
				title: translate('table.saveProfileTitle', 'Save Column Profile'),
				message: translate('table.profileNamePrompt', 'Enter a name for this profile:'),
				placeholder: translate('table.profileName', 'Profile name'),
				confirmText: translate('common.save', 'Save'),
				onConfirm: function(name) {
					if (name) {
						self._addProfile({
							name: name,
							description: '',
							columns: visibleColumns,
							columnWidths: self._getColumnWidths(),
							columnOrder: self._getColumnOrder()
						});
						self._applyProfileByName(name);
					}
				}
			});
		} else {
			var name = prompt(translate('table.profileNameShort', 'Enter profile name:'));
			if (!name) return;

			this._addProfile({
				name: name,
				description: '',
				columns: visibleColumns,
				columnWidths: this._getColumnWidths(),
				columnOrder: this._getColumnOrder()
			});

			this._applyProfileByName(name);
		}
	};

	/**
	 * Show manage profiles dialog
	 */
	TableInstance.prototype._showManageProfilesDialog = function() {
		var self = this;
		var userProfiles = this._columnProfiles.profiles.filter(function(p) {
			return !p.predefined;
		});

		if (userProfiles.length === 0) {
			this._notify('info', translate('table.noUserProfiles', 'No user-created profiles to manage.'));
			return;
		}

		var profileNames = userProfiles.map(function(p) { return p.name; }).join('\n');

		if (adapters.modal) {
			adapters.modal.prompt({
				title: translate('table.manageProfilesTitle', 'Manage Profiles'),
				message: translate('table.deleteProfilePrompt', 'Enter profile name to delete:') + '\n\n' + profileNames,
				placeholder: translate('table.profileName', 'Profile name'),
				confirmText: translate('common.delete', 'Delete'),
				confirmClass: 'tabla-btn-danger',
				onConfirm: function(toDelete) {
					if (toDelete) {
						self._columnProfiles.profiles = self._columnProfiles.profiles.filter(function(p) {
							return p.name !== toDelete || p.predefined;
						});
						self._saveProfilesToStorage();
						self._rebuildProfileMenu();
						self._notify('success', translate('table.profileDeleted', 'Profile "{name}" deleted.', { name: toDelete }));
					}
				}
			});
		} else {
			var toDelete = prompt(translate('table.deleteProfilePrompt', 'Enter profile name to delete:') + '\n\n' + profileNames);
			if (toDelete) {
				this._columnProfiles.profiles = this._columnProfiles.profiles.filter(function(p) {
					return p.name !== toDelete || p.predefined;
				});
				this._saveProfilesToStorage();
				this._rebuildProfileMenu();
			}
		}
	};

	/**
	 * Bring what is drawn in line with the columns' state: which are shown, how wide
	 * they are, and the totals under them
	 * @private
	 */
	TableInstance.prototype._render = function() {
		var self = this;
		if (this.isDestroyed || !this.columns || !this.wrapper) return;

		this.columns.forEach(function(col, index) {
			if (col.data === null || col.data === undefined) return;

			// Shown or hidden, as the column's state says
			if (self._columnVisibility && own(self._columnVisibility, col.data)) {
				var visible = self._columnVisibility[col.data] !== false;
				if ((col.visible !== false) !== visible || self._drawnVisible(index) !== visible) {
					self._toggleColumnVisibility(index, visible);
				}
				var box = self.wrapper.el.querySelector('.tabla-column-visibility-dropdown input[data-column-index="' + index + '"]');
				if (box) {
					box.checked = visible;
				}
			}

			// As wide as its definition says
			var defined = self.config.columns.find(function(c) { return c.data === col.data; });
			if (defined && defined.width && self._headerRow) {
				var th = self._headerRow.querySelector('th[data-column-index="' + index + '"]');
				if (th) {
					col.width = defined.width;
					th.style.width = defined.width;
				}
			}
		});

		if (this._aggregations) {
			this._renderAggregations();
		}
	};

	/**
	 * Whether a column's header cell is drawn and not hidden by hand
	 * @private
	 */
	TableInstance.prototype._drawnVisible = function(columnIndex) {
		if (!this._headerRow) return true;
		var th = this._headerRow.querySelector('th[data-column-index="' + columnIndex + '"]');
		return !!th && th.style.display !== 'none' && !th.classList.contains('tabla-hidden');
	};

	/**
	 * Check if column is visible
	 */
	TableInstance.prototype._isColumnVisible = function(colData) {
		if (!this._columnVisibility) {
			return true;
		}
		return this._columnVisibility[colData] !== false;
	};

	/**
	 * Set column visibility
	 */
	TableInstance.prototype._setColumnVisible = function(colData, visible) {
		if (!this._columnVisibility) {
			this._columnVisibility = {};
		}
		this._columnVisibility[colData] = visible;

		// Update column definition
		var col = this.config.columns.find(function(c) {
			return c.data === colData;
		});
		if (col) {
			col.visible = visible;
		}
	};

	/**
	 * Get column widths
	 */
	TableInstance.prototype._getColumnWidths = function() {
		var widths = {};
		this.config.columns.forEach(function(col) {
			if (col.width) {
				widths[col.data] = col.width;
			}
		});
		return widths;
	};

	/**
	 * Set column width
	 */
	TableInstance.prototype._setColumnWidth = function(colData, width) {
		var col = this.config.columns.find(function(c) {
			return c.data === colData;
		});
		if (col) {
			col.width = width;
		}
	};

	/**
	 * Get column order
	 */
	TableInstance.prototype._getColumnOrder = function() {
		return this.config.columns.map(function(col) {
			return col.data;
		});
	};

	/**
	 * Reorder columns
	 */
	TableInstance.prototype._reorderColumns = function(order) {
		var self = this;
		var orderedColumns = [];

		// First, add columns in specified order
		order.forEach(function(colData) {
			var col = self.config.columns.find(function(c) {
				return c.data === colData;
			});
			if (col) {
				orderedColumns.push(col);
			}
		});

		// Then, add any remaining columns not in order
		this.config.columns.forEach(function(col) {
			if (order.indexOf(col.data) === -1) {
				orderedColumns.push(col);
			}
		});

		this.config.columns = orderedColumns;
	};

	/**
	 * Initialize server sync for profiles
	 */
	TableInstance.prototype._initProfileServerSync = function() {
		var config = this.config.columnProfiles;
		if (!config || !config.serverSync || !config.serverSync.enabled) return;

		this._loadProfilesFromServer();
	};

	/**
	 * Load profiles from server
	 */
	TableInstance.prototype._loadProfilesFromServer = function() {
		var config = this.config.columnProfiles.serverSync;
		var self = this;

		var url = config.endpoint + '?context=' + encodeURIComponent(config.context);

		fetch(url, {
			method: 'GET',
			headers: { 'Accept': 'application/json' }
		})
		.then(function(response) { return response.json(); })
		.then(function(data) {
			if (data.profiles) {
				data.profiles.forEach(function(p) {
					self._addProfile(p, false);
				});
				self._rebuildProfileMenu();
			}
		})
		.catch(function(err) {
			logWarn('[Tabla] Failed to load profiles from server:', err);
		});
	};

	/**
	 * Sync profile to server
	 */
	TableInstance.prototype._syncProfileToServer = function(profile) {
		var config = this.config.columnProfiles.serverSync;
		if (!config || !config.enabled) return;

		fetch(config.endpoint, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'Accept': 'application/json'
			},
			body: JSON.stringify({
				context: config.context,
				profile: profile
			})
		}).catch(function(err) {
			logWarn('[Tabla] Failed to sync profile to server:', err);
		});
	};

	// =========================================================================
	// Aggregations Methods
	// =========================================================================

	/**
	 * Initialize Aggregations
	 */
	TableInstance.prototype._initAggregations = function() {
		var config = this.config.aggregations;
		if (!config || !config.enabled) return;

		this._aggregations = {
			config: config,
			calculated: {},
			serverSide: config.serverSide && config.serverSide.enabled
		};

		// Create footer if needed
		if (config.position === 'footer' || config.position === 'both' || !config.position) {
			this._createAggregationFooter();
		}

		// Create header row if needed
		if (config.position === 'header' || config.position === 'both') {
			this._createAggregationHeader();
		}
	};

	/**
	 * Create aggregation footer
	 */
	TableInstance.prototype._createAggregationFooter = function() {
		var table = this.tableEl ? this.tableEl.el : null;
		if (!table) return;

		// Find or create tfoot
		var tfoot = table.querySelector('tfoot');
		if (!tfoot) {
			tfoot = document.createElement('tfoot');
			table.appendChild(tfoot);
		}

		this._aggregationFooter = tfoot;
	};

	/**
	 * Create aggregation header row
	 */
	TableInstance.prototype._createAggregationHeader = function() {
		var tableEl = this.tableEl ? this.tableEl.el : null;
		if (!tableEl) return;
		
		var thead = tableEl.querySelector('thead');
		if (!thead) return;

		var row = D.create('tr').classAdd('tabla-aggregation-row');
		this._aggregationHeader = row.el;

		// Insert after header row
		var headerRow = thead.querySelector('tr');
		if (headerRow && headerRow.nextSibling) {
			thead.insertBefore(row.el, headerRow.nextSibling);
		} else {
			thead.appendChild(row.el);
		}
	};

	/**
	 * Calculate and render aggregations
	 */
	TableInstance.prototype._calculateAggregations = function() {
		if (!this._aggregations) return;

		var config = this._aggregations.config;
		var self = this;

		// Use server-side aggregations if available
		if (this._aggregations.serverSide && this._aggregations.serverData) {
			this._aggregations.calculated = this._aggregations.serverData;
		} else {
			// Calculate client-side
			if (config.columns) {
				Object.keys(config.columns).forEach(function(column) {
					var colConfig = config.columns[column];

					// Handle array of aggregations
					if (Array.isArray(colConfig)) {
						self._aggregations.calculated[column] = colConfig.map(function(agg) {
							return self._calculateAggregation(column, agg);
						});
					} else {
						self._aggregations.calculated[column] = self._calculateAggregation(column, colConfig);
					}
				});
			}
		}

		// Render
		this._renderAggregations();

		// Emit event
		this._emit('aggregationsCalculated', { aggregations: this._aggregations.calculated });

		// Callback
		if (typeof config.onCalculate === 'function') {
			config.onCalculate(this._aggregations.calculated);
		}
	};

	/**
	 * Calculate single aggregation
	 */
	TableInstance.prototype._calculateAggregation = function(column, aggConfig) {
		var self = this;
		var dataSource = this.displayData && this.displayData.length > 0 ? this.displayData : this.data;

		// Normalize string config to object: 'sum' -> { type: 'sum' }
		if (typeof aggConfig === 'string') {
			aggConfig = { type: aggConfig };
		}

		var values = dataSource.map(function(row) {
			return row[column];
		}).filter(function(v) {
			return v !== null && v !== undefined && v !== '';
		});

		var numericValues = values.map(function(v) {
			return parseFloat(v);
		}).filter(function(v) {
			return !isNaN(v);
		});

		var result = {
			type: aggConfig.type,
			label: aggConfig.label || '',
			value: null,
			formatted: ''
		};

		switch (aggConfig.type) {
			case 'sum':
				result.value = numericValues.reduce(function(a, b) { return a + b; }, 0);
				break;

			case 'avg':
			case 'average':
				result.value = numericValues.length > 0
					? numericValues.reduce(function(a, b) { return a + b; }, 0) / numericValues.length
					: 0;
				break;

			case 'min':
				result.value = numericValues.length > 0
					? Math.min.apply(Math, numericValues)
					: null;
				break;

			case 'max':
				result.value = numericValues.length > 0
					? Math.max.apply(Math, numericValues)
					: null;
				break;

			case 'count':
				result.value = values.length;
				break;

			case 'countDistinct':
				var unique = [];
				values.forEach(function(v) {
					if (unique.indexOf(v) === -1) unique.push(v);
				});
				result.value = unique.length;
				break;

			case 'weightedAvg':
				var weights = dataSource.map(function(row) {
					return parseFloat(row[aggConfig.weightColumn]) || 0;
				});
				var totalWeight = weights.reduce(function(a, b) { return a + b; }, 0);
				var weightedSum = 0;
				numericValues.forEach(function(v, i) {
					weightedSum += v * weights[i];
				});
				result.value = totalWeight > 0 ? weightedSum / totalWeight : 0;
				break;

			case 'first':
				result.value = values.length > 0 ? values[0] : null;
				break;

			case 'last':
				result.value = values.length > 0 ? values[values.length - 1] : null;
				break;

			case 'median':
				if (numericValues.length > 0) {
					var sorted = numericValues.slice().sort(function(a, b) { return a - b; });
					var mid = Math.floor(sorted.length / 2);
					result.value = sorted.length % 2
						? sorted[mid]
						: (sorted[mid - 1] + sorted[mid]) / 2;
				}
				break;

			case 'stddev':
				if (numericValues.length > 0) {
					var avg = numericValues.reduce(function(a, b) { return a + b; }, 0) / numericValues.length;
					var squareDiffs = numericValues.map(function(v) {
						return Math.pow(v - avg, 2);
					});
					var avgSquareDiff = squareDiffs.reduce(function(a, b) { return a + b; }, 0) / squareDiffs.length;
					result.value = Math.sqrt(avgSquareDiff);
				}
				break;

			case 'custom':
				if (typeof aggConfig.fn === 'function') {
					result.value = aggConfig.fn(values, dataSource, numericValues);
					// Custom function may return formatted string directly
					if (typeof result.value === 'string') {
						result.formatted = result.value;
						return result;
					}
				}
				break;
		}

		// Format the value
		result.formatted = this._formatAggregationValue(result.value, aggConfig.format);

		return result;
	};

	/**
	 * Format aggregation value
	 */
	TableInstance.prototype._formatAggregationValue = function(value, format) {
		if (value === null || value === undefined) return '-';

		var config = this._aggregations && this._aggregations.config.formatting || {};
		var formatConfig = config[format] || {};

		switch (format) {
			case 'number':
				return this._formatAggNumber(value, formatConfig);
			case 'currency':
				return this._formatAggCurrency(value, formatConfig);
			case 'percent':
				return this._formatAggPercent(value, formatConfig);
			default:
				if (typeof value === 'number') {
					return this._formatAggNumber(value, { decimals: 2 });
				}
				return String(value);
		}
	};

	/**
	 * Format number for aggregation
	 */
	TableInstance.prototype._formatAggNumber = function(value, config) {
		var decimals = config.decimals !== undefined ? config.decimals : 0;

		// A separator given is used as given. Without one the number reads as the
		// active language writes it.
		if (!config.thousandsSeparator) {
			try {
				return Number(value).toLocaleString(localeCode(), {
					minimumFractionDigits: decimals,
					maximumFractionDigits: decimals
				});
			} catch (e) {
				// an unknown tag: the plain form below
			}
		}
		var separator = config.thousandsSeparator || ',';

		var parts = value.toFixed(decimals).split('.');
		parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, separator);

		return parts.join('.');
	};

	/**
	 * Format currency for aggregation
	 */
	TableInstance.prototype._formatAggCurrency = function(value, config) {
		var prefix = config.prefix || '$';
		var suffix = config.suffix || '';
		var formatted = this._formatAggNumber(value, config);

		return prefix + formatted + suffix;
	};

	/**
	 * Format percent for aggregation
	 */
	TableInstance.prototype._formatAggPercent = function(value, config) {
		var decimals = config.decimals !== undefined ? config.decimals : 2;
		var suffix = config.suffix || '%';

		return value.toFixed(decimals) + suffix;
	};

	/**
	 * Render aggregations
	 */
	TableInstance.prototype._renderAggregations = function() {
		if (this._aggregationFooter) {
			this._renderAggregationRow(this._aggregationFooter, 'footer');
		}

		if (this._aggregationHeader) {
			this._renderAggregationRow(this._aggregationHeader, 'header');
		}
	};

	/**
	 * Render aggregation row
	 */
	TableInstance.prototype._renderAggregationRow = function(container, position) {
		var self = this;
		var calculated = this._aggregations.calculated;

		container.innerHTML = '';

		var row = D.create('tr').classAdd('tabla-aggregation-row');

		// Check if control column should be visible (only when there are hidden columns)
		var hiddenCount = (this.hiddenColumns ? this.hiddenColumns.length : 0) + 
		                  (this.manuallyHiddenColumns ? this.manuallyHiddenColumns.length : 0);
		var controlColumnVisible = hiddenCount > 0;
		
		// Get array of responsively hidden column indices
		var responsivelyHidden = this.hiddenColumns || [];

		// Use this.columns (includes dynamically added control/checkbox columns), not this.config.columns
		this.columns.forEach(function(col, colIndex) {
			// Skip hidden columns (user-toggled visibility)
			if (self._columnVisibility && self._columnVisibility[col.data] === false) {
				return;
			}

			// Check if this is a special column (use name since data might be null)
			var isControlColumn = col.name === '_control' || col.data === '_control';
			var isSelectColumn = col.name === '_select' || col.data === '_select';
			var isActionsColumn = col.name === '_actions' || col.data === '_actions';
			
			// Check if column is responsively hidden
			var isResponsivelyHidden = responsivelyHidden.indexOf(colIndex) !== -1;

			var td = D.create('td')
				.classAdd('tabla-aggregation-cell')
				.attr('data-column-index', colIndex);
			
			// Apply responsive hidden class if needed
			if (isResponsivelyHidden) {
				td.classAdd('tabla-hidden');
			}

			// Control column: always include but hide with CSS class when not visible
			if (isControlColumn) {
				if (!controlColumnVisible) {
					td.classAdd('tabla-hidden');
				}
				row.append(td);
				return;
			}

			// Select and actions columns: empty cells
			if (isSelectColumn || isActionsColumn) {
				row.append(td);
				return;
			}

			var aggData = calculated[col.data];

			if (!aggData) {
				row.append(td);
				return;
			}

			// Handle multiple aggregations
			if (Array.isArray(aggData)) {
				var multiContainer = D.create('div').classAdd('tabla-aggregation-multi');

				aggData.forEach(function(agg) {
					var line = D.create('div').classAdd('tabla-aggregation-line');

					if (agg.label) {
						line.append(
							D.create('span')
								.classAdd('tabla-aggregation-label')
								.text(agg.label + ' ')
						);
					}

					line.append(
						D.create('span')
							.classAdd('tabla-aggregation-value')
							.text(agg.formatted)
					);

					multiContainer.append(line);
				});

				td.append(multiContainer);
			} else {
				if (aggData.label) {
					td.append(
						D.create('span')
							.classAdd('tabla-aggregation-label')
							.text(aggData.label + ' ')
					);
				}

				td.append(
					D.create('span')
						.classAdd('tabla-aggregation-value')
						.text(aggData.formatted)
				);
			}

			row.append(td);
		});

		D.one(container).append(row);
	};

	/**
	 * Store server-side aggregations from response
	 */
	TableInstance.prototype._storeServerAggregations = function(response) {
		if (!this._aggregations || !this._aggregations.serverSide) return;

		var key = this._aggregations.config.serverSide.key || 'aggregations';
		if (response[key]) {
			this._aggregations.serverData = response[key];
		}
	};

	/**
	 * Calculate group aggregations
	 */
	TableInstance.prototype._calculateGroupAggregations = function(groupKey, groupRows) {
		var config = this._aggregations && this._aggregations.config.groups;
		if (!config || !config.enabled) return null;

		var self = this;
		var groupAggs = {};

		Object.keys(config.columns).forEach(function(column) {
			var colConfig = config.columns[column];
			var values = groupRows.map(function(row) { return row[column]; });
			var numericValues = values.map(function(v) {
				return parseFloat(v);
			}).filter(function(v) {
				return !isNaN(v);
			});

			var result = { type: colConfig.type, label: colConfig.label || '', value: null };

			switch (colConfig.type) {
				case 'sum':
					result.value = numericValues.reduce(function(a, b) { return a + b; }, 0);
					break;
				case 'avg':
					result.value = numericValues.length > 0
						? numericValues.reduce(function(a, b) { return a + b; }, 0) / numericValues.length
						: 0;
					break;
				case 'count':
					result.value = groupRows.length;
					break;
				case 'min':
					result.value = numericValues.length > 0
						? Math.min.apply(Math, numericValues)
						: null;
					break;
				case 'max':
					result.value = numericValues.length > 0
						? Math.max.apply(Math, numericValues)
						: null;
					break;
			}

			result.formatted = self._formatAggregationValue(result.value, colConfig.format);
			groupAggs[column] = result;
		});

		return groupAggs;
	};

	/**
	 * Render group subtotal row
	 */
	TableInstance.prototype._renderGroupSubtotalRow = function(groupKey, groupAggs) {
		var self = this;

		var row = D.create('tr')
			.classAdd('tabla-group-subtotal')
			.attr('data-group', groupKey);

		this.config.columns.forEach(function(col) {
			var td = D.create('td');

			if (col.data === self.config.groupBy) {
				td.text(translate('table.subtotal', '{group} Subtotal', { group: groupKey }))
				   .classAdd('tabla-group-subtotal-label');
			} else if (groupAggs && groupAggs[col.data]) {
				var agg = groupAggs[col.data];
				if (agg.label) {
					td.append(D.create('span').classAdd('tabla-aggregation-label').text(agg.label + ' '));
				}
				td.append(D.create('span').classAdd('tabla-aggregation-value').text(agg.formatted));
			}

			row.append(td);
		});

		return row.el;
	};

	// =========================================================================
	// LiveBinding Methods
	// =========================================================================

	/**
	 * Initialize LiveBinding integration
	 */
	TableInstance.prototype._initLiveBinding = function() {
		var config = this.config.liveBinding;
		if (!config || !config.enabled) return;

		var self = this;

		// Store binding state
		this._liveBinding = {
			connected: false,
			source: null,
			lastUpdate: null,
			paused: false,
			destroyed: false
		};

		// Create live indicator
		this._createLiveIndicator();

		// Initialize based on source type
		switch (config.source) {
			case 'ajax':
				this._initAjaxLiveBinding(config.ajax || {});
				break;
			case 'websocket':
				this._initWebSocketBinding(config.websocket || {});
				break;
			case 'eventsource':
				this._initEventSourceBinding(config.eventsource || {});
				break;
			case 'custom':
				// Custom source - user handles updates via API
				this._liveBinding.source = 'custom';
				this._setLiveConnected(true);
				break;
			default:
				logWarn('[Tabla] Unknown liveBinding source:', config.source);
		}
	};

	/**
	 * Initialize AJAX polling live binding
	 */
	TableInstance.prototype._initAjaxLiveBinding = function(config) {
		var self = this;
		var url = config.url || this.config.ajaxUrl;
		var interval = config.interval || 30000;
		var debounce = config.debounce || 1000;
		var retryAttempts = config.retryAttempts || 3;
		var retryDelay = config.retryDelay || 5000;

		var retryCount = 0;
		var debounceTimer = null;

		// Debounced fetch function
		var fetchData = function() {
			if (self._liveBinding.paused || self._liveBinding.destroyed) return;

			if (debounceTimer) {
				clearTimeout(debounceTimer);
			}

			debounceTimer = setTimeout(function() {
				self._liveAjaxFetch(url, retryAttempts, retryDelay, function(success) {
					if (success) {
						retryCount = 0;
						self._setLiveConnected(true);
					} else {
						retryCount++;
						if (retryCount >= retryAttempts) {
							self._setLiveConnected(false);
						}
					}
				});
			}, debounce);
		};

		// Set up polling interval (don't do initial fetch - _loadData handles it)
		this._liveBinding.pollInterval = setInterval(fetchData, interval);

		// Store for cleanup
		this._liveBinding.source = 'ajax';
		this._liveBinding.fetchData = fetchData;
		this._setLiveConnected(true);
	};

	/**
	 * Perform AJAX fetch for live binding
	 */
	TableInstance.prototype._liveAjaxFetch = function(url, retryAttempts, retryDelay, callback) {
		var self = this;
		var config = this.config.liveBinding;
		var attempt = 0;

		var doFetch = function() {
			var params = Object.assign({}, self.config.extraAjaxData || {}, {
				page: self.currentPage,
				pageLength: self.config.pageLength,
				orderBy: self.sortOrder.column,
				orderDir: self.sortOrder.direction,
				search: self.searchQuery
			});

			if (self._liveBinding.lastUpdate) {
				params._since = self._liveBinding.lastUpdate;
			}

			fetch(url + '?' + new URLSearchParams(params).toString(), {
				method: 'GET',
				headers: { 'Accept': 'application/json' }
			})
			.then(function(response) { return response.json(); })
			.then(function(response) {
				var data = config.transform ? config.transform(response) : response.data || response;
				if (Array.isArray(data)) {
					self._handleLiveUpdate(data, response);
				}
				self._liveBinding.lastUpdate = new Date().toISOString();
				callback(true);
			})
			.catch(function(error) {
				attempt++;
				if (attempt < retryAttempts) {
					setTimeout(doFetch, retryDelay);
				} else {
					if (typeof config.onError === 'function') {
						config.onError(error);
					}
					callback(false);
				}
			});
		};

		doFetch();
	};

	/**
	 * A WebSocket of the table's own, opened on config.url. Each message is JSON:
	 * { type: 'update' | 'insert' | 'delete' | 'refresh' | 'batch', ... }. With channels
	 * given, one { type: 'subscribe', channel } is sent for each on every connect
	 * (config.subscribeMessage(channel) writes another shape).
	 * @private
	 */
	TableInstance.prototype._initOwnWebSocket = function(config) {
		var self = this;
		var liveConfig = this.config.liveBinding;
		var live = this._liveBinding;
		var channels = config.channels || config.channel || [];
		var retryDelay = config.retryDelay || 3000;
		var maxDelay = config.maxRetryDelay || 30000;
		var attempt = 0;

		if (!Array.isArray(channels)) {
			channels = [channels];
		}
		live.wsChannels = channels;
		live.source = 'websocket';

		var open = function() {
			if (!self._liveBinding || live.destroyed || live.paused) return;

			var ws;
			try {
				ws = new WebSocket(config.url, config.protocols || undefined);
			} catch (e) {
				logWarn('[Tabla] WebSocket could not open:', e);
				return;
			}
			live.ws = ws;

			ws.onopen = function() {
				attempt = 0;
				channels.forEach(function(channel) {
					ws.send(typeof config.subscribeMessage === 'function'
						? config.subscribeMessage(channel)
						: JSON.stringify({ type: 'subscribe', channel: channel }));
				});
				self._setLiveConnected(true);
				if (typeof liveConfig.onConnect === 'function') {
					liveConfig.onConnect();
				}
			};

			ws.onmessage = function(event) {
				if (live.paused || live.destroyed) return;
				var message;
				try {
					message = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
				} catch (e) {
					logWarn('[Tabla] WebSocket message is not JSON:', e);
					return;
				}
				if (message) {
					self._handleWebSocketMessage(message);
				}
			};

			ws.onclose = function() {
				if (live.ws !== ws) return;
				live.ws = null;
				if (!self._liveBinding || live.destroyed) return;
				self._setLiveConnected(false);
				if (typeof liveConfig.onDisconnect === 'function') {
					liveConfig.onDisconnect('Connection closed');
				}
				if (live.paused || config.reconnect === false) return;
				attempt++;
				live.wsRetry = setTimeout(open, Math.min(maxDelay, retryDelay * attempt));
			};

			ws.onerror = function() {
				// onclose follows and does the work
			};
		};

		live.closeSocket = function() {
			clearTimeout(live.wsRetry);
			if (live.ws) {
				var ws = live.ws;
				live.ws = null;
				ws.onclose = null;
				try { ws.close(); } catch (e) { /* closed already */ }
			}
		};

		live.reconnect = function() {
			if (!live.ws) {
				clearTimeout(live.wsRetry);
				open();
			}
		};

		open();
	};

	/**
	 * Initialize WebSocket live binding: on the socket the page shares, or the table's own
	 */
	TableInstance.prototype._initWebSocketBinding = function(config) {
		var self = this;
		var liveConfig = this.config.liveBinding;

		if (!adapters.socket) {
			if (config.url && typeof window.WebSocket === 'function') {
				this._initOwnWebSocket(config);
			} else {
				logWarn('[Tabla] websocket live binding needs a url, or a shared socket: Tabla.use(\'socket\', socket)');
			}
			return;
		}

		// Get channels from config
		var channels = config.channels || config.channel;
		if (!channels) {
			logWarn('[Tabla] WebSocket channel(s) required');
			return;
		}

		// Normalize to array
		if (!Array.isArray(channels)) {
			channels = [channels];
		}

		// Store unsubscribe functions for cleanup
		this._liveBinding.wsUnsubscribes = [];
		this._liveBinding.wsChannels = channels;

		// Handler for WebSocket messages
		var messageHandler = function(message) {
			if (self._liveBinding.paused) return;
			self._handleWebSocketMessage(message);
		};

		// Subscribe to each channel
		channels.forEach(function(channel) {
			var unsubscribe = adapters.socket.subscribe(channel, messageHandler);
			if (unsubscribe) {
				self._liveBinding.wsUnsubscribes.push(unsubscribe);
			}
		});

		// Handler for connection status changes
		var statusHandler = function(data) {
			if (data.status === 'connected') {
				self._setLiveConnected(true);
				if (typeof liveConfig.onConnect === 'function') {
					liveConfig.onConnect();
				}
			} else if (data.status === 'disconnected' || data.status === 'reconnecting') {
				self._setLiveConnected(false);
				if (data.status === 'disconnected' && typeof liveConfig.onDisconnect === 'function') {
					liveConfig.onDisconnect('Connection closed');
				}
			}
		};

		// Listen for connection status changes
		adapters.socket.on('status_changed', statusHandler);
		this._liveBinding.wsStatusHandler = statusHandler;

		// Set initial connection state based on current WebSocket status
		this._setLiveConnected(adapters.socket.isConnected());

		this._liveBinding.source = 'websocket';

		// Reconnect function now just checks if WebSocket is initialized
		this._liveBinding.reconnect = function() {
			if (!adapters.socket.isInitialized()) {
				adapters.socket.init();
			}
			if (!adapters.socket.isConnected()) {
				adapters.socket.connect();
			}
		};
	};

	/**
	 * Handle WebSocket message
	 */
	TableInstance.prototype._handleWebSocketMessage = function(message) {
		var config = this.config.liveBinding;

		// Skip pong messages
		if (message.type === 'pong') return;

		// Handle different message types
		switch (message.type) {
			case 'update':
			case 'insert':
				this._handleRowUpdate(message.data);
				break;
			case 'delete':
				this._handleRowDelete(message.id || (message.data && message.data.id));
				break;
			case 'refresh':
				this._loadData();
				break;
			case 'batch':
				this._handleBatchUpdate(message.updates || []);
				break;
			default:
				// Transform and handle as data update
				var data = config.transform ? config.transform(message) : message;
				if (Array.isArray(data)) {
					this._handleLiveUpdate(data);
				}
		}
	};

	/**
	 * Initialize EventSource (SSE) live binding
	 */
	TableInstance.prototype._initEventSourceBinding = function(config) {
		var self = this;
		var liveConfig = this.config.liveBinding;

		if (!config.url) {
			logWarn('[Tabla] EventSource URL required');
			return;
		}

		var eventSource = new EventSource(config.url, {
			withCredentials: config.withCredentials || false
		});

		eventSource.onopen = function() {
			self._setLiveConnected(true);
			if (typeof liveConfig.onConnect === 'function') {
				liveConfig.onConnect();
			}
		};

		// Listen to specific event types
		var eventTypes = config.eventTypes || ['message'];
		eventTypes.forEach(function(eventType) {
			eventSource.addEventListener(eventType, function(event) {
				if (self._liveBinding.paused) return;

				try {
					var data = JSON.parse(event.data);
					self._handleSSEEvent(eventType, data);
				} catch (e) {
					logWarn('[Tabla] Failed to parse SSE data:', e);
				}
			});
		});

		eventSource.onerror = function(error) {
			self._setLiveConnected(false);
			if (typeof liveConfig.onError === 'function') {
				liveConfig.onError(error);
			}
			if (typeof liveConfig.onDisconnect === 'function') {
				liveConfig.onDisconnect('SSE connection error');
			}
		};

		this._liveBinding.eventSource = eventSource;
		this._liveBinding.source = 'eventsource';
	};

	/**
	 * Handle SSE event
	 */
	TableInstance.prototype._handleSSEEvent = function(eventType, data) {
		switch (eventType) {
			case 'update':
			case 'insert':
				this._handleRowUpdate(data);
				break;
			case 'delete':
				this._handleRowDelete(data.id);
				break;
			default:
				if (Array.isArray(data)) {
					this._handleLiveUpdate(data);
				} else if (data.data) {
					this._handleLiveUpdate(data.data);
				}
		}
	};

	/**
	 * Handle live data update
	 */
	TableInstance.prototype._handleLiveUpdate = function(newData, meta) {
		var config = this.config.liveBinding;
		var self = this;

		if (!Array.isArray(newData)) {
			newData = [newData];
		}

		// Filter updates
		if (typeof config.filter === 'function') {
			newData = newData.filter(config.filter);
		}

		// Merge strategies
		var changes = { updated: [], inserted: [], deleted: [] };
		var mergeStrategy = config.mergeStrategy || 'smart';

		switch (mergeStrategy) {
			case 'replace':
				// Replace all data
				this.data = newData;
				changes.updated = newData;
				break;

			case 'merge':
				// Merge by ID
				newData.forEach(function(item) {
					var existingIndex = -1;
					for (var i = 0; i < self.data.length; i++) {
						if (self._rowKey(self.data[i]) === self._rowKey(item)) {
							existingIndex = i;
							break;
						}
					}

					if (existingIndex !== -1) {
						Object.assign(self.data[existingIndex], item);
						changes.updated.push(item);
					} else {
						self.data.push(item);
						changes.inserted.push(item);
					}
				});
				break;

			case 'smart':
			default:
				// Smart merge - detect changes
				var existingIds = this.data.map(function(d) { return String(self._rowKey(d)); });
				var newIds = newData.map(function(d) { return String(self._rowKey(d)); });

				// Find inserts and updates
				newData.forEach(function(item) {
					var existingIndex = existingIds.indexOf(String(self._rowKey(item)));
					if (existingIndex === -1) {
						self.data.push(item);
						changes.inserted.push(item);
					} else {
						// Check for updates
						var existing = self.data[existingIndex];
						if (JSON.stringify(existing) !== JSON.stringify(item)) {
							Object.assign(existing, item);
							changes.updated.push(item);
						}
					}
				});

				// Find deletes (if meta indicates full dataset)
				if (meta && meta.complete) {
					self.data = self.data.filter(function(item) {
						if (newIds.indexOf(String(self._rowKey(item))) === -1) {
							changes.deleted.push(item);
							return false;
						}
						return true;
					});
				}
				break;
		}

		// Update totals if provided
		if (meta && meta.recordsTotal !== undefined) {
			this.totalRecords = meta.recordsTotal;
		}
		if (meta && meta.recordsFiltered !== undefined) {
			this.filteredRecords = meta.recordsFiltered;
		}

		// Re-render
		this._applyClientFilters();
		this._renderData();

		// Highlight updated rows
		if (config.highlightUpdates) {
			this._highlightRows(
				changes.updated.concat(changes.inserted),
				config.highlightDuration || 2000
			);
		}

		// Emit event
		this._emit('liveUpdate', changes);

		// Callback
		if (typeof config.onUpdate === 'function') {
			config.onUpdate(changes);
		}
	};

	/**
	 * Handle single row update
	 */
	TableInstance.prototype._handleRowUpdate = function(rowData) {
		var config = this.config.liveBinding || {};
		var self = this;

		// Filter
		if (typeof config.filter === 'function' && !config.filter(rowData)) {
			return;
		}

		// Find and update or insert
		var existingIndex = -1;
		for (var i = 0; i < this.data.length; i++) {
			if (this._rowKey(this.data[i]) === this._rowKey(rowData)) {
				existingIndex = i;
				break;
			}
		}

		var isInsert = existingIndex === -1;

		if (isInsert) {
			this.data.unshift(rowData); // Insert at top
		} else {
			Object.assign(this.data[existingIndex], rowData);
		}

		// Re-render
		this._applyClientFilters();
		this._renderData();

		// Highlight
		if (config.highlightUpdates) {
			this._highlightRows([rowData], config.highlightDuration || 2000);
		}

		// Emit event
		this._emit('liveUpdate', {
			updated: isInsert ? [] : [rowData],
			inserted: isInsert ? [rowData] : [],
			deleted: []
		});

		if (typeof config.onUpdate === 'function') {
			config.onUpdate({
				updated: isInsert ? [] : [rowData],
				inserted: isInsert ? [rowData] : [],
				deleted: []
			});
		}
	};

	/**
	 * Handle row delete
	 */
	TableInstance.prototype._handleRowDelete = function(id) {
		var self = this;
		var config = this.config.liveBinding || {};

		var deleted = null;
		this.data = this.data.filter(function(d) {
			if (String(self._rowKey(d)) === String(id)) {
				deleted = d;
				return false;
			}
			return true;
		});

		if (!deleted) return;

		// Remove row from DOM
		this._removeRowFromDom(id);

		// Update counts
		this.totalRecords = Math.max(0, this.totalRecords - 1);
		this.filteredRecords = Math.max(0, this.filteredRecords - 1);

		// Update info
		this._updateInfo();

		// Emit event
		this._emit('liveUpdate', { updated: [], inserted: [], deleted: [deleted] });

		if (typeof config.onUpdate === 'function') {
			config.onUpdate({ updated: [], inserted: [], deleted: [deleted] });
		}
	};

	/**
	 * Handle batch update
	 */
	TableInstance.prototype._handleBatchUpdate = function(updates) {
		var self = this;

		updates.forEach(function(update) {
			switch (update.type) {
				case 'update':
				case 'insert':
					// Queue updates, don't re-render each time
					var existingIndex = -1;
					for (var i = 0; i < self.data.length; i++) {
						if (self._rowKey(self.data[i]) === self._rowKey(update.data)) {
							existingIndex = i;
							break;
						}
					}
					if (existingIndex !== -1) {
						Object.assign(self.data[existingIndex], update.data);
					} else {
						self.data.push(update.data);
					}
					break;
				case 'delete':
					self.data = self.data.filter(function(d) {
						return String(self._rowKey(d)) !== String(update.id);
					});
					break;
			}
		});

		// Re-render once after all updates
		this._applyClientFilters();
		this._renderData();
	};

	/**
	 * Remove row from DOM
	 */
	TableInstance.prototype._removeRowFromDom = function(id) {
		var tableEl = this.tableEl ? this.tableEl.el : null;
		if (!tableEl) return;
		
		var tr = tableEl.querySelector('tr[data-id="' + id + '"]');
		if (tr) {
			// Animate out
			D.one(tr).classAdd('tabla-row-removing');
			setTimeout(function() {
				if (tr.parentNode) {
					tr.parentNode.removeChild(tr);
				}
			}, 300);
		}
	};

	/**
	 * Highlight rows temporarily
	 */
	TableInstance.prototype._highlightRows = function(rows, duration) {
		var self = this;

		rows.forEach(function(row) {
			var tr = self.element.querySelector('tr[data-id="' + self._rowKey(row) + '"]');
			if (!tr) return;

			D.one(tr).classAdd('tabla-row-updated');

			setTimeout(function() {
				D.one(tr).classRemove('tabla-row-updated');
			}, duration);
		});
	};

	/**
	 * Set live connection status
	 */
	TableInstance.prototype._setLiveConnected = function(connected) {
		if (!this._liveBinding) return;

		this._liveBinding.connected = connected;

		// Update UI indicator
		var indicator = this.container.querySelector('.tabla-live-indicator');
		if (indicator) {
			D.one(indicator)
				.classRemove('tabla-live-connected', 'tabla-live-disconnected')
				.classAdd(connected ? 'tabla-live-connected' : 'tabla-live-disconnected');
		}

		// Emit event
		this._emit(connected ? 'liveConnected' : 'liveDisconnected', {});
	};

	/**
	 * Create live status indicator
	 */
	TableInstance.prototype._createLiveIndicator = function() {
		var config = this.config.liveBinding;
		if (!config || !config.enabled) return;
		if (config.showIndicator === false) return;
		var indicator = D.create('span')
			.classAdd('tabla-live-indicator')
			.classAdd('tabla-live-disconnected')
			.attr('title', translate('table.liveUpdates', 'Live updates'))
			.append(D.create('span').classAdd('tabla-live-dot'))
			.append(D.create('span').classAdd('tabla-live-label').text(translate('table.live', 'Live')));

		// Add to header actions
		var headerActions = D.one(this.container).one('.tabla-header-actions');
		if (headerActions) {
			headerActions.append(indicator);
		} else {
			// Add before table
			D.one(this.container).prepend(indicator);
		}
	};

	// =========================================================================
	// Responsive
	// =========================================================================

	/**
	 * Default breakpoints
	 */
	var DEFAULT_BREAKPOINTS = [
		{ name: 'mobile', width: 480 },
		{ name: 'mobile-l', width: 640 },
		{ name: 'tablet', width: 768 },
		{ name: 'tablet-l', width: 1024 },
		{ name: 'laptop', width: 1280 },
		{ name: 'desktop', width: 10000 }
	];

	/**
	 * Determine current breakpoint based on container width
	 * @param {boolean} force - Force recalculation even if breakpoint hasn't changed
	 */
	TableInstance.prototype._determineBreakpoint = function(force) {
		if (!this.config.responsive) return;

		// Use wrapper element for width detection (container may be replaced)
		var widthElement = this.wrapper && this.wrapper.el ? this.wrapper.el : this.container;
		var containerWidth = widthElement.offsetWidth || window.innerWidth;
		
		// Skip if container has no width (still hidden)
		if (containerWidth === 0) return;
		
		if (this.config.debug) {
			console.log('[Tabla] _determineBreakpoint containerWidth:', containerWidth, 'force:', !!force);
		}
		
		// Support responsive as object { enabled: true, breakpoints: [...] } or just breakpoints at config level
		var responsiveConfig = typeof this.config.responsive === 'object' ? this.config.responsive : {};
		var breakpoints = responsiveConfig.breakpoints || this.config.breakpoints || DEFAULT_BREAKPOINTS;
		
		// Ensure breakpoints is an array
		if (!Array.isArray(breakpoints)) {
			breakpoints = DEFAULT_BREAKPOINTS;
		}
		
		var newBreakpoint = 'desktop';

		// Sort breakpoints by width descending
		var sorted = breakpoints.slice().sort(function(a, b) {
			return b.width - a.width;
		});

		for (var i = 0; i < sorted.length; i++) {
			if (containerWidth <= sorted[i].width) {
				newBreakpoint = sorted[i].name;
			}
		}

		if (force || newBreakpoint !== this.currentBreakpoint) {
			this.currentBreakpoint = newBreakpoint;
			this._updateResponsiveColumns();

			if (this.config.debug) {
				console.log('[Tabla] Breakpoint changed:', newBreakpoint, '(' + containerWidth + 'px)', force ? '(forced)' : '');
			}

			this._emit('breakpointChange', { breakpoint: newBreakpoint, width: containerWidth });
		}
	};

	/**
	 * Handle window resize
	 */
	TableInstance.prototype._handleResize = function() {
		var self = this;

		// Debounce resize
		if (this._resizeTimeout) {
			clearTimeout(this._resizeTimeout);
		}

		this._resizeTimeout = setTimeout(function() {
			self._determineBreakpoint();
		}, 100);
	};

	/**
	 * Update visible columns based on breakpoint
	 */
	TableInstance.prototype._updateResponsiveColumns = function() {
		if (!this.config.responsive) return;

		if (this.config.debug) {
			console.log('[Tabla] _updateResponsiveColumns called, breakpoint:', this.currentBreakpoint);
			console.log('[Tabla] tbody rows before:', this.tbody && this.tbody.el ? this.tbody.el.querySelectorAll('tr').length : 0);
		}

		var self = this;
		var breakpoint = this.currentBreakpoint;
		// Use this.columns (processed) not this.config.columns (original)
		var columns = this.columns;

		// Get minimum priority for this breakpoint
		var maxPriority = this._getMaxPriorityForBreakpoint(breakpoint);

		if (this.config.debug) {
			console.log('[Tabla] maxPriority for breakpoint:', maxPriority);
			console.log('[Tabla] Column priorities:', columns.map(function(c) { 
				return { name: c.name || c.data, priority: c.responsivePriority, visible: c.visible }; 
			}));
		}

		var columnsToShow = [];
		var columnsToHide = [];
		var manuallyHiddenColumns = [];  // Columns hidden via column visibility toggle

		columns.forEach(function(col, index) {
			// Checkbox, select and control columns always show
			if (col.type === 'checkbox' || col.name === '_control' || col.name === '_select') {
				columnsToShow.push(index);
				return;
			}
			
			// Check if column is manually hidden via column visibility
			// These columns should stay hidden and not be touched by responsive
			if (col.visible === false) {
				manuallyHiddenColumns.push(index);
				return;
			}

			// Check explicit responsive config
			if (col.responsive && typeof col.responsive === 'object') {
				if (col.responsive[breakpoint] === false) {
					columnsToHide.push(index);
					return;
				}
			}

			// Check priority - columns without explicit responsivePriority always show
			// Lower priority numbers = more important = stay visible longer
			// Higher priority numbers = less important = hide first
			var colPriority = col.responsivePriority;
			if (colPriority === undefined || colPriority === null) {
				// No priority set - always show
				columnsToShow.push(index);
			} else if (colPriority > maxPriority) {
				// Priority exceeds breakpoint threshold - hide (less important)
				columnsToHide.push(index);
			} else {
				columnsToShow.push(index);
			}
		});

		// Store visibility info (include manually hidden in hidden count for control column)
		this.visibleColumns = columnsToShow;
		this.hiddenColumns = columnsToHide;
		this.manuallyHiddenColumns = manuallyHiddenColumns;

		if (this.config.debug) {
			console.log('[Tabla] Responsive: columnsToShow:', columnsToShow, 'columnsToHide:', columnsToHide, 'manuallyHidden:', manuallyHiddenColumns);
			console.log('[Tabla] Total columns:', columns.length, 'visible:', columnsToShow.length, 'hidden:', columnsToHide.length, 'manuallyHidden:', manuallyHiddenColumns.length);
		}

		// Apply visibility (only for responsive columns, not manually hidden ones)
		this._applyColumnVisibility(columnsToShow, columnsToHide);

		if (this.config.debug) {
			console.log('[Tabla] After _applyColumnVisibility, tbody rows:', this.tbody && this.tbody.el ? this.tbody.el.querySelectorAll('tr').length : 0);
		}

		// Show control column if ANY columns are hidden (responsive OR manual)
		var totalHidden = columnsToHide.length + manuallyHiddenColumns.length;
		this._updateControlColumn(totalHidden > 0);

		// Re-render aggregation row to update hidden columns
		if (this._aggregations) {
			this._renderAggregations();
		}

		// Collapse all expanded details rows when breakpoint changes
		this._collapseAllDetails();

		if (this.config.debug) {
			console.log('[Tabla] After _collapseAllDetails, tbody rows:', this.tbody && this.tbody.el ? this.tbody.el.querySelectorAll('tr').length : 0);
		}
	};

	/**
	 * Get breakpoint priority number
	 */
	TableInstance.prototype._getBreakpointPriority = function(breakpoint) {
		var priorities = {
			'desktop': 1,
			'laptop': 2,
			'tablet-l': 3,
			'tablet': 4,
			'mobile-l': 5,
			'mobile': 6
		};
		return priorities[breakpoint] || 1;
	};

	/**
	 * Get maximum priority to show at breakpoint
	 * Priority scale: 1-10 (lower = more important = stays visible longer)
	 * Columns with no responsivePriority always remain visible
	 */
	TableInstance.prototype._getMaxPriorityForBreakpoint = function(breakpoint) {
		// Threshold = maximum priority value to SHOW at this breakpoint
		// Lower priority number = more important = stays visible longer
		// Columns with priority > threshold will be hidden
		// At desktop (widest), threshold is high - show all columns
		// At mobile (narrowest), threshold is low - only priority 1-2 shown
		var thresholds = {
			'desktop': 10000,   // Show all (priority 1-10000)
			'laptop': 6,        // Show priority 1-6
			'tablet-l': 5,      // Show priority 1-5
			'tablet': 4,        // Show priority 1-4
			'mobile-l': 3,      // Show priority 1-3
			'mobile': 2         // Show priority 1-2
		};
		return thresholds[breakpoint] || 10000;
	};

	/**
	 * Apply column visibility to DOM
	 */
	TableInstance.prototype._applyColumnVisibility = function(show, hide) {
		var self = this;

		// Update column state
		var columns = this.config.columns;
		columns.forEach(function(col, index) {
			col._responsive_hidden = hide.indexOf(index) !== -1;
		});

		// Check if any columns are being hidden (responsive mode active)
		var hasHiddenColumns = hide.length > 0;

		// A column hidden by hand, or defined visible: false, stays hidden whatever the width
		var manual = this.manuallyHiddenColumns || [];

		// Headers - update visibility and widths
		if (this._headerRow) {
			var headers = this._headerRow.querySelectorAll('th');
			for (var i = 0; i < headers.length; i++) {
				var th = headers[i];
				var index = parseInt(th.getAttribute('data-column-index'), 10);
				if (!isNaN(index)) {
					if (hide.indexOf(index) !== -1 || manual.indexOf(index) !== -1) {
						th.classList.add('tabla-hidden');
					} else {
						th.classList.remove('tabla-hidden');
						// When responsive mode is active, clear fixed widths so columns can expand
						// When back to desktop, restore original widths
						if (hasHiddenColumns) {
							// Store original width if not already stored
							if (!th.hasAttribute('data-original-width') && th.style.width) {
								th.setAttribute('data-original-width', th.style.width);
							}
							th.style.width = '';
						} else {
							// Restore original width if we stored one
							var originalWidth = th.getAttribute('data-original-width');
							if (originalWidth) {
								th.style.width = originalWidth;
							}
						}
					}
				}
			}
		}

		// Body cells
		if (this.tbody && this.tbody.el) {
			var rows = this.tbody.el.querySelectorAll('tr:not(.tabla-details-row)');
			for (var r = 0; r < rows.length; r++) {
				var cells = rows[r].querySelectorAll('td');
				for (var c = 0; c < cells.length; c++) {
					var td = cells[c];
					var colIndex = parseInt(td.getAttribute('data-column-index'), 10);
					if (!isNaN(colIndex)) {
						if (hide.indexOf(colIndex) !== -1 || manual.indexOf(colIndex) !== -1) {
							td.classList.add('tabla-hidden');
						} else {
							td.classList.remove('tabla-hidden');
						}
					}
				}
			}
		}

		// Footer cells
		if (this._tfoot) {
			var footerCells = this._tfoot.querySelectorAll('td');
			for (var f = 0; f < footerCells.length; f++) {
				var ftd = footerCells[f];
				var fIndex = parseInt(ftd.getAttribute('data-column-index'), 10);
				if (!isNaN(fIndex)) {
					if (hide.indexOf(fIndex) !== -1) {
						ftd.classList.add('tabla-hidden');
					} else {
						ftd.classList.remove('tabla-hidden');
					}
				}
			}
		}
	};

	/**
	 * Update control column visibility
	 */
	TableInstance.prototype._updateControlColumn = function(show) {
		var controlHeader = this._headerRow ? this._headerRow.querySelector('th.tabla-control-header') : null;
		var controlCells = this.tbody && this.tbody.el ? this.tbody.el.querySelectorAll('td.tabla-control-cell') : [];

		if (show) {
			if (controlHeader) controlHeader.classList.remove('tabla-hidden');
			for (var i = 0; i < controlCells.length; i++) {
				controlCells[i].classList.remove('tabla-hidden');
			}
		} else {
			if (controlHeader) controlHeader.classList.add('tabla-hidden');
			for (var j = 0; j < controlCells.length; j++) {
				controlCells[j].classList.add('tabla-hidden');
			}
		}
	};

	/**
	 * Handle control button click to expand/collapse details
	 */
	TableInstance.prototype._handleControlClick = function(e) {
		var btn = e.target.closest('.tabla-control-btn');
		if (!btn) return;

		e.stopPropagation();

		var row = btn.closest('tr');
		if (!row) return;

		var rowIndex = parseInt(row.getAttribute('data-index'), 10);
		var isExpanded = row.classList.contains('tabla-row-expanded');

		if (isExpanded) {
			this._collapseDetails(row);
		} else {
			this._expandDetails(row, rowIndex);
		}
	};

	/**
	 * Expand details row
	 */
	TableInstance.prototype._expandDetails = function(row, rowIndex) {
		var self = this;
		var rowData = this.displayData ? this.displayData[rowIndex] : this.data[rowIndex];

		if (!rowData) return;

		// Mark as expanded
		row.classList.add('tabla-row-expanded');
		var btn = row.querySelector('.tabla-control-btn');
		if (btn) {
			btn.setAttribute('aria-expanded', 'true');
			btn.innerHTML = iconHtml('minus');
		}

		// Create details row
		var detailsRow = D.create('tr')
			.classAdd('tabla-details-row')
			.attr('data-parent-index', rowIndex);

		// Details cell spans all visible columns
		var visibleCount = (this.visibleColumns ? this.visibleColumns.length : this.config.columns.length);
		var detailsCell = D.create('td')
			.classAdd('tabla-details-cell')
			.attr('colspan', visibleCount);

		detailsRow.append(detailsCell);

		// Build details content from hidden columns
		var detailsList = D.create('ul')
			.classAdd('tabla-details-list');

		detailsCell.append(detailsList);

		var columns = this.config.columns;
		columns.forEach(function(col, index) {
			if (!col._responsive_hidden) return;
			if (col.name === '_control' || col.type === 'checkbox') return;

			var value = self._getNestedValue(rowData, col.data);
			var displayValue = self._renderCellContent(value, col, rowData, rowIndex);

			var li = D.create('li')
				.classAdd('tabla-details-item');

			var titleSpan = D.create('span')
				.classAdd('tabla-details-title')
				.text((col.title || col.data) + ': ');

			var dataSpan = D.create('span')
				.classAdd('tabla-details-data');

			// Handle HTML content
			if (typeof displayValue === 'string' && displayValue.indexOf('<') !== -1) {
				dataSpan.el.innerHTML = displayValue;
			} else {
				dataSpan.text(displayValue !== null && displayValue !== undefined ? displayValue : '');
			}

			li.append(titleSpan).append(dataSpan);
			detailsList.append(li);
		});

		// Insert after row
		if (row.nextSibling) {
			row.parentNode.insertBefore(detailsRow.el, row.nextSibling);
		} else {
			row.parentNode.appendChild(detailsRow.el);
		}

		// Announce for accessibility
		if (Announce) {
			Announce.polite(translate('table.detailsExpanded', 'Row details expanded'));
		}
	};

	/**
	 * Collapse details row
	 */
	TableInstance.prototype._collapseDetails = function(row) {
		var rowIndex = row.getAttribute('data-index');

		// Mark as collapsed
		row.classList.remove('tabla-row-expanded');
		var btn = row.querySelector('.tabla-control-btn');
		if (btn) {
			btn.setAttribute('aria-expanded', 'false');
			btn.innerHTML = iconHtml('plus');
		}

		// Remove details row
		var detailsRow = row.parentNode.querySelector(
			'.tabla-details-row[data-parent-index="' + rowIndex + '"]'
		);
		if (detailsRow) {
			detailsRow.parentNode.removeChild(detailsRow);
		}

		// Announce for accessibility
		if (Announce) {
			Announce.polite(translate('table.detailsCollapsed', 'Row details collapsed'));
		}
	};

	/**
	 * Collapse all expanded rows
	 */
	TableInstance.prototype._collapseAllDetails = function() {
		if (!this.tbody || !this.tbody.el) return;

		var self = this;
		var expanded = this.tbody.el.querySelectorAll('.tabla-row-expanded');
		for (var i = 0; i < expanded.length; i++) {
			self._collapseDetails(expanded[i]);
		}
	};

	// =========================================================================
	// Buttons
	// =========================================================================

	/**
	 * Initialize buttons
	 */
	TableInstance.prototype._initButtons = function() {
		if (!this.config.buttons) return;
		
		// Must have at least one button type enabled
		var hasItems = this.config.buttons.items && this.config.buttons.items.length > 0;
		var hasExport = this.config.buttons.export && this.config.buttons.export.length > 0;
		var hasColvis = this.config.buttons.colvis === true;
		
		if (!hasItems && !hasExport && !hasColvis) return;

		var container = this.config.buttons.container;
		if (typeof container === 'string') {
			container = document.querySelector(container);
		}
		if (!container) {
			container = this._createButtonContainer();
		}

		this._buttonContainer = container;
		this._buttons = [];

		// Load saved column visibility
		this._loadColumnVisibility();

		var self = this;
		
		// Create custom buttons first
		if (hasItems) {
			this.config.buttons.items.forEach(function(config) {
				if (config) { // Filter out null entries
					self._createButton(config, container);
				}
			});
		}
		
		// Add export buttons
		if (hasExport) {
			var exportFormats = this.config.buttons.export;
			exportFormats.forEach(function(format) {
				var exportConfig = {
					type: 'export',
					exportType: format.toLowerCase(),
					text: iconHtml(format === 'xlsx' ? 'sheet' : 'file') + ' ' + format.toUpperCase(),
					className: 'tabla-btn-secondary',
					title: translate('table.exportAs', 'Export as {format}', { format: format.toUpperCase() })
				};
				self._createButton(exportConfig, container);
			});
		}
		
		// Add column visibility button
		if (hasColvis) {
			var colvisConfig = {
				type: 'columnVisibility',
				text: iconHtml('columns') + ' ' + escapeHtml(translate('table.columns', 'Columns')),
				className: 'tabla-btn-secondary',
				title: translate('table.columnVisibility', 'Toggle column visibility')
			};
			self._createButton(colvisConfig, container);
		}

		// Update states initially
		this._updateButtonStates();
	};

	/**
	 * Create default button container
	 */
	TableInstance.prototype._createButtonContainer = function() {
		// Use the toolbar if it exists (preferred)
		if (this.toolbar && this.toolbar.el) {
			var leftGroup = this.toolbar.el.querySelector('.tabla-toolbar-left');
			if (leftGroup) return leftGroup;
		}
		
		var tableEl = this.tableEl ? this.tableEl.el : null;
		if (!tableEl) return null;
		
		// Use the wrapper we created
		var wrapperEl = this.wrapper ? this.wrapper.el : null;
		if (!wrapperEl) {
			wrapperEl = tableEl.parentNode;
		}
		if (!wrapperEl) return null;
		
		var container = D.create('div')
			.classAdd('tabla-buttons')
			.classAdd('tabla-btn-group')
			.classAdd('tabla-gap-below');

		// Prepend to wrapper instead of insertBefore
		wrapperEl.insertBefore(container.el, wrapperEl.firstChild);

		return container.el;
	};

	/**
	 * Create individual button
	 */
	TableInstance.prototype._createButton = function(config, container) {
		var self = this;
		if (config.type === 'separator') {
			var sep = D.create('div')
				.classAdd('tabla-btn-group-separator');
			D.one(container).append(sep);
			return;
		}

		var btn = D.create('button')
			.classAdd('tabla-btn')
			.classAdd(config.className || 'tabla-btn-outline')
			.attr('type', 'button');
		
		// ID attribute
		if (config.id) {
			btn.attr('id', config.id);
		}
		
		// Disabled state
		if (config.disabled) {
			btn.attr('disabled', 'disabled');
		}

		// Icon
		if (config.icon) {
			var icon = iconFrom(config.icon);
			btn.append(icon);
			if (config.text) {
				btn.append(D.create('span').text(' ' + config.text));
			}
		} else if (config.text && config.text.indexOf('<') !== -1) {
			// Text contains HTML (like icons)
			btn.html(config.text);
		} else {
			btn.text(config.text || translate('table.button', 'Button'));
		}

		// Tooltip
		if (config.title) {
			btn.attr('title', config.title);
		}

		// Store reference
		var buttonInfo = {
			element: btn.el,
			config: config
		};
		this._buttons.push(buttonInfo);

		// Click handler
		btn.on('click', function(e) {
			e.preventDefault();
			self._handleButtonClick(config, e);
		});

		// Special button types
		if (config.type === 'columnVisibility') {
			this._setupColumnVisibilityButton(btn, config, container);
			return; // Don't append directly, handled by dropdown setup
		}

		// Dropdown button
		if (config.dropdown && Array.isArray(config.dropdown)) {
			this._setupDropdownButton(btn, config, container);
			return; // Don't append directly, handled by dropdown setup
		}

		D.one(container).append(btn);

		return btn;
	};
	
	/**
	 * Setup dropdown button with menu items
	 */
	TableInstance.prototype._setupDropdownButton = function(btn, config, container) {
		var self = this;
		
		// Create dropdown wrapper
		var dropdownWrapper = D.create('div')
			.classAdd('tabla-dropdown');
		
		// Add button with dropdown toggle
		btn.classAdd('tabla-dropdown-toggle');
		dropdownWrapper.append(btn);
		
		// Create dropdown menu
		var menu = D.create('ul').classAdd('tabla-menu');
		
		config.dropdown.forEach(function(item) {
			var li = D.create('li');
			var a = D.create('a')
				.classAdd('tabla-menu-item')
				.attr('href', '#');
			
			if (item.text && item.text.indexOf('<') !== -1) {
				a.html(item.text);
			} else {
				a.text(item.text || translate('table.item', 'Item'));
			}
			
			a.on('click', function(e) {
				e.preventDefault();
				if (typeof item.action === 'function') {
					item.action.call(null, e, self);
				}
			});
			
			li.append(a);
			menu.append(li);
		});
		
		dropdownWrapper.append(menu);
		D.one(container).append(dropdownWrapper);

		var control = wireDropdown(btn.el, menu.el);
		this._cleanups.push(function() { control.destroy(); });
		
		return dropdownWrapper;
	};

	/**
	 * Handle button click
	 */
	TableInstance.prototype._handleButtonClick = function(config, e) {
		switch (config.type) {
			case 'export':
				this._handleExport(config);
				break;
			case 'columnVisibility':
				// Handled by dropdown
				break;
			case 'custom':
			default:
				// Call action function for custom type or any button with an action
				if (typeof config.action === 'function') {
					config.action.call(null, e, this);
				}
				break;
		}
	};

	/**
	 * Update button states (enabled/disabled)
	 */
	TableInstance.prototype._updateButtonStates = function() {
		var self = this;

		if (!this._buttons) return;

		this._buttons.forEach(function(btnInfo) {
			if (typeof btnInfo.config.enabled === 'function') {
				var isEnabled = btnInfo.config.enabled(self);
				btnInfo.element.disabled = !isEnabled;
				D.one(btnInfo.element).classToggle('disabled', !isEnabled);
			}
		});
	};

	// =========================================================================
	// Export
	// =========================================================================

	/**
	 * Handle export
	 */
	TableInstance.prototype._handleExport = function(config) {
		var format = config.format || config.exportType || 'csv';

		// Server-side export
		if (config.serverExport) {
			this._serverExport(config);
			return;
		}

		// Client-side export
		switch (format) {
			case 'csv':
				this._exportCSV(config);
				break;
			case 'xlsx':
				this._exportXLSX(config);
				break;
			case 'json':
				this._exportJSON(config);
				break;
		}
	};

	/**
	 * Client-side CSV export
	 */
	TableInstance.prototype._exportCSV = function(config) {
		config = config || {};
		var self = this;
		var rows = [];
		var columns = this.config.columns.filter(function(col) {
			return col.visible !== false && col.type !== 'checkbox' && col.exportable !== false;
		});

		// Header row
		var headers = columns.map(function(col) {
			return self._escapeCSV(col.title || col.data);
		});
		rows.push(headers.join(','));

		// Data rows
		this.data.forEach(function(row) {
			var values = columns.map(function(col) {
				var value = self._getNestedValue(row, col.data);

				// Apply export renderer if provided
				if (typeof col.exportRender === 'function') {
					value = col.exportRender(value, row);
				} else if (col.type === 'date' && value) {
					value = self._formatExportDate(value);
				} else if (col.type === 'money' && value !== null) {
					value = parseFloat(value).toFixed(2);
				}

				return self._escapeCSV(value);
			});
			rows.push(values.join(','));
		});

		var csv = rows.join('\n');
		var filename = (config.filename || this.config.tableName || 'export') + '_' + this._getTimestamp() + '.csv';

		this._downloadFile(csv, filename, 'text/csv;charset=utf-8');

		// Also call legacy callback if present
		if (typeof this.config.onExportCSV === 'function') {
			this.config.onExportCSV(this.searchQuery, this);
		}
	};

	/**
	 * Escape value for CSV
	 */
	TableInstance.prototype._escapeCSV = function(value) {
		if (value === null || value === undefined) return '';

		var str = String(value);

		// Escape quotes and wrap if contains special chars
		if (str.indexOf('"') !== -1 || str.indexOf(',') !== -1 || str.indexOf('\n') !== -1) {
			str = '"' + str.replace(/"/g, '""') + '"';
		}

		return str;
	};

	/**
	 * Client-side XLSX export (requires SheetJS)
	 */
	TableInstance.prototype._exportXLSX = function(config) {
		config = config || {};

		if (typeof XLSX === 'undefined') {
			logError('[Tabla] XLSX library not loaded');
			this._notify('error', translate('table.excelUnavailable', 'Excel export not available'));
			return;
		}

		var self = this;
		var columns = this.config.columns.filter(function(col) {
			return col.visible !== false && col.type !== 'checkbox' && col.exportable !== false;
		});

		// Build worksheet data
		var wsData = [];

		// Headers
		var headers = columns.map(function(col) {
			return col.title || col.data;
		});
		wsData.push(headers);

		// Data
		this.data.forEach(function(row) {
			var values = columns.map(function(col) {
				var value = self._getNestedValue(row, col.data);

				if (typeof col.exportRender === 'function') {
					value = col.exportRender(value, row);
				}

				return value;
			});
			wsData.push(values);
		});

		// Create workbook
		var ws = XLSX.utils.aoa_to_sheet(wsData);
		var wb = XLSX.utils.book_new();
		XLSX.utils.book_append_sheet(wb, ws, config.sheetName || translate('table.sheetName', 'Data'));

		// Download
		var filename = (config.filename || this.config.tableName || 'export') + '_' + this._getTimestamp() + '.xlsx';
		XLSX.writeFile(wb, filename);

		// Also call legacy callback if present
		if (typeof this.config.onExportExcel === 'function') {
			this.config.onExportExcel(this.searchQuery, this);
		}
	};

	/**
	 * JSON export
	 */
	TableInstance.prototype._exportJSON = function(config) {
		config = config || {};
		var columns = this.config.columns.filter(function(col) {
			return col.visible !== false && col.type !== 'checkbox' && col.exportable !== false;
		});

		var self = this;
		var exportData = this.data.map(function(row) {
			var obj = {};
			columns.forEach(function(col) {
				var key = col.data;
				obj[key] = self._getNestedValue(row, col.data);
			});
			return obj;
		});

		var json = JSON.stringify(exportData, null, 2);
		var filename = (config.filename || this.config.tableName || 'export') + '_' + this._getTimestamp() + '.json';

		this._downloadFile(json, filename, 'application/json');
	};

	/**
	 * Server-side export
	 */
	TableInstance.prototype._serverExport = function(config) {
		var params = {};

		// Copy extra ajax data
		if (this.config.extraAjaxData) {
			for (var key in this.config.extraAjaxData) {
				if (this.config.extraAjaxData.hasOwnProperty(key)) {
					params[key] = this.config.extraAjaxData[key];
				}
			}
		}

		params.search = this.searchQuery || '';
		params.sort = this.sortColumn || '';
		params.sort_dir = this.sortDirection || '';
		params.format = config.format || 'xlsx';

		var url = config.serverUrl || this.config.ajaxUrl + '/export';
		var queryParts = [];

		for (var k in params) {
			if (params.hasOwnProperty(k)) {
				var value = params[k];
				if (Array.isArray(value)) {
					value.forEach(function(v) {
						queryParts.push(encodeURIComponent(k) + '[]=' + encodeURIComponent(v));
					});
				} else {
					queryParts.push(encodeURIComponent(k) + '=' + encodeURIComponent(value));
				}
			}
		}

		var queryString = queryParts.join('&');

		// Open in new window/tab
		window.open(url + '?' + queryString, '_blank');
	};

	/**
	 * Download file helper
	 */
	TableInstance.prototype._downloadFile = function(content, filename, mimeType) {
		var blob = new Blob([content], { type: mimeType });
		var url = URL.createObjectURL(blob);

		var link = document.createElement('a');
		link.href = url;
		link.download = filename;
		link.style.display = 'none';

		document.body.appendChild(link);
		link.click();
		document.body.removeChild(link);

		URL.revokeObjectURL(url);
	};

	/**
	 * Get timestamp for filename
	 */
	TableInstance.prototype._getTimestamp = function() {
		var now = new Date();
		var pad = function(n) { return n < 10 ? '0' + n : n; };

		return now.getFullYear() +
		       pad(now.getMonth() + 1) +
		       pad(now.getDate()) + '_' +
		       pad(now.getHours()) +
		       pad(now.getMinutes()) +
		       pad(now.getSeconds());
	};

	/**
	 * Format date for export
	 */
	TableInstance.prototype._formatExportDate = function(value) {
		if (!value) return '';

		var date = new Date(value);
		if (isNaN(date.getTime())) return value;

		var pad = function(n) { return n < 10 ? '0' + n : n; };

		return date.getFullYear() + '-' +
		       pad(date.getMonth() + 1) + '-' +
		       pad(date.getDate()) + ' ' +
		       pad(date.getHours()) + ':' +
		       pad(date.getMinutes());
	};

	// =========================================================================
	// Column Visibility
	// =========================================================================

	/**
	 * Setup column visibility dropdown
	 */
	TableInstance.prototype._setupColumnVisibilityButton = function(btn, config, container) {
		var self = this;
		// Create dropdown
		var dropdown = D.create('div')
			.classAdd('tabla-column-visibility-dropdown')
			.classAdd('tabla-menu')
			.classAdd('tabla-menu-checklist');

		// Use processed columns array (includes control column if responsive)
		// This ensures indices match the actual DOM
		this.columns.forEach(function(col, index) {
			// Skip the expand, selection and checkbox columns: they are not data
			if (col.type === 'checkbox' || col.name === '_control' || col.name === '_select') return;
			if (col.hideable === false) return;

			var item = D.create('label')
				.classAdd('tabla-menu-item')
				.classAdd('tabla-flex-center');

			var checkbox = D.create('input')
				.attr('type', 'checkbox')
				.attr('data-column-index', index)
				.classAdd('tabla-check')
				.classAdd('tabla-gap-end');

			if (col.visible !== false) {
				checkbox.attr('checked', 'checked');
			}

			var label = D.create('span').text(col.title || col.data);

			item.append(checkbox).append(label);

			checkbox.on('change', function() {
				self._toggleColumnVisibility(index, this.checked);
			});

			dropdown.append(item);
		});

		// Create dropdown wrapper
		var dropdownWrapper = D.create('div')
			.classAdd('tabla-dropdown');

		btn.classAdd('tabla-dropdown-toggle');

		// Add button and dropdown to wrapper
		dropdownWrapper.append(btn);
		dropdownWrapper.append(dropdown);

		D.one(container).append(dropdownWrapper);

		// a checklist stays open while columns are ticked
		var control = wireDropdown(btn.el, dropdown.el, { keepOpen: true });
		this._cleanups.push(function() { control.destroy(); });
	};

	/**
	 * Toggle column visibility
	 */
	TableInstance.prototype._toggleColumnVisibility = function(columnIndex, visible) {
		// Use processed columns array (includes control column if responsive)
		var column = this.columns[columnIndex];
		if (!column) return;

		column.visible = visible;
		
		// Also update original config columns if this column exists there
		if (this.config.columns) {
			var configCol = this.config.columns.find(function(c) {
				return c.data === column.data;
			});
			if (configCol) {
				configCol.visible = visible;
			}
		}

		// Update header using data-column-index attribute
		if (this._headerRow) {
			var headerCell = this._headerRow.querySelector('th[data-column-index="' + columnIndex + '"]');
			if (headerCell) {
				headerCell.style.display = visible ? '' : 'none';
				// a column that began hidden carries the class: shown again, it loses it
				if (visible) { headerCell.classList.remove('tabla-hidden'); }
			}
		}

		// Update all body cells using data-column-index attribute
		if (this.tbody && this.tbody.el) {
			var bodyCells = this.tbody.el.querySelectorAll('td[data-column-index="' + columnIndex + '"]');
			for (var i = 0; i < bodyCells.length; i++) {
				bodyCells[i].style.display = visible ? '' : 'none';
				if (visible) { bodyCells[i].classList.remove('tabla-hidden'); }
			}
		}

		// Update footer if exists
		if (this._tfoot) {
			var footerCells = this._tfoot.querySelectorAll('td[data-column-index="' + columnIndex + '"]');
			for (var j = 0; j < footerCells.length; j++) {
				footerCells[j].style.display = visible ? '' : 'none';
			}
		}

		// Store preference
		this._saveColumnVisibility();
		
		// Recalculate responsive layout
		if (this.config.responsive) {
			this._determineBreakpoint(true);
		}

		// Emit event
		this._emit('columnVisibility', {
			columnIndex: columnIndex,
			column: column,
			visible: visible
		});
	};

	/**
	 * Save column visibility to localStorage
	 */
	TableInstance.prototype._saveColumnVisibility = function() {
		if (!this.config.stateStorage) return;
		if (!this.config.tableName) return;

		var key = 'tabla_columns_' + this.config.tableName;
		var visibility = {};

		this.config.columns.forEach(function(col) {
			if (col.data) {
				visibility[col.data] = col.visible !== false;
			}
		});

		try {
			localStorage.setItem(key, JSON.stringify(visibility));
		} catch (e) {
			// localStorage not available
		}
	};

	/**
	 * Load column visibility from localStorage
	 */
	TableInstance.prototype._loadColumnVisibility = function() {
		if (!this.config.stateStorage) return;
		if (!this.config.tableName) return;

		var key = 'tabla_columns_' + this.config.tableName;

		try {
			var saved = localStorage.getItem(key);
			if (saved) {
				var visibility = JSON.parse(saved);
				var self = this;

				this.config.columns.forEach(function(col) {
					if (col.data && visibility.hasOwnProperty(col.data)) {
						col.visible = visibility[col.data];
					}
				});
			}
		} catch (e) {
			// localStorage not available
		}
	};

	// =========================================================================
	// Animations
	// =========================================================================

	/**
	 * Default animation config
	 */
	var DEFAULT_ANIMATION_CONFIG = {
		enabled: true,
		highlightDuration: 2000,
		removeDuration: 300,
		insertDuration: 300,
		highlightClass: 'tabla-row-highlight',
		removeClass: 'tabla-row-removing',
		insertClass: 'tabla-row-inserting'
	};

	/**
	 * Initialize animations
	 */
	TableInstance.prototype._initAnimations = function() {
		// Animations are enabled by default
		// Config can override via this.config.animations
	};

	/**
	 * Get animation config with defaults
	 */
	TableInstance.prototype._getAnimationConfig = function() {
		var config = {};
		var defaults = DEFAULT_ANIMATION_CONFIG;
		var userConfig = this.config.animations || {};

		for (var key in defaults) {
			if (defaults.hasOwnProperty(key)) {
				config[key] = userConfig.hasOwnProperty(key) ? userConfig[key] : defaults[key];
			}
		}

		return config;
	};

	/**
	 * Highlight a row by ID
	 * @param {string|number} id - Row ID
	 * @param {string} type - 'update', 'create', 'success', 'warning', 'error'
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.highlightRow = function(id, type) {
		var config = this._getAnimationConfig();
		if (!config.enabled) return this;

		var row = this._findRowById(id);
		if (!row) return this;
		var baseClass = config.highlightClass;
		var typeClass = baseClass + '--' + (type || 'update');

		// Remove existing highlight classes
		D.one(row)
			.classRemove(baseClass)
			.classRemove(baseClass + '--update')
			.classRemove(baseClass + '--create')
			.classRemove(baseClass + '--success')
			.classRemove(baseClass + '--warning')
			.classRemove(baseClass + '--error');

		// Force reflow to restart animation
		void row.offsetWidth;

		// Add highlight
		D.one(row).classAdd(baseClass).classAdd(typeClass);

		// Remove after duration
		var self = this;
		setTimeout(function() {
			if (row && row.parentNode) {
				D.one(row).classRemove(baseClass).classRemove(typeClass);
			}
		}, config.highlightDuration);

		return this;
	};

	/**
	 * Highlight multiple rows
	 * @param {Array} ids - Array of row IDs
	 * @param {string} type - Highlight type
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.highlightRows = function(ids, type) {
		var self = this;
		ids.forEach(function(id) {
			self.highlightRow(id, type);
		});
		return this;
	};

	/**
	 * Find row element by ID
	 * @param {string|number} id - Row ID
	 * @returns {HTMLElement|null}
	 */
	TableInstance.prototype._findRowById = function(id) {
		if (!this.tbody || !this.tbody.el) return null;

		var rows = this.tbody.el.querySelectorAll('tr[data-id]');
		for (var i = 0; i < rows.length; i++) {
			if (rows[i].getAttribute('data-id') == id) {
				return rows[i];
			}
		}
		return null;
	};

	/**
	 * Remove row with animation
	 * @param {string|number} id - Row ID
	 * @param {Function} callback - Called after removal complete
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.removeRowAnimated = function(id, callback) {
		var row = this._findRowById(id);
		if (!row) {
			if (callback) callback();
			return this;
		}

		var config = this._getAnimationConfig();
		if (!config.enabled) {
			this._removeRowFromDomAnimated(row);
			this._removeFromData(id);
			if (callback) callback();
			return this;
		}

		var self = this;

		// Add removing class for animation
		D.one(row)
			.classAdd(config.removeClass)
			.style({
				transition: 'all ' + config.removeDuration + 'ms ease-out',
				opacity: '0',
				transform: 'translateX(-20px)'
			});

		// Wait for animation
		setTimeout(function() {
			self._removeRowFromDomAnimated(row);
			self._removeFromData(id);

			// Update pagination info
			self._updateInfo();
			self._updatePagination();

			if (callback) callback();
		}, config.removeDuration);

		return this;
	};

	/**
	 * Remove multiple rows with staggered animation
	 * @param {Array} ids - Array of row IDs
	 * @param {Function} callback - Called after all removed
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.removeRowsAnimated = function(ids, callback) {
		var self = this;
		var config = this._getAnimationConfig();
		var staggerDelay = 50;

		if (!config.enabled || ids.length === 0) {
			ids.forEach(function(id) {
				var row = self._findRowById(id);
				if (row) {
					self._removeRowFromDomAnimated(row);
					self._removeFromData(id);
				}
			});
			if (callback) callback();
			return this;
		}

		var completed = 0;

		ids.forEach(function(id, index) {
			setTimeout(function() {
				self.removeRowAnimated(id, function() {
					completed++;
					if (completed === ids.length && callback) {
						callback();
					}
				});
			}, index * staggerDelay);
		});

		return this;
	};

	/**
	 * Remove row from DOM (animation version)
	 * @param {HTMLElement} row - Row element
	 */
	TableInstance.prototype._removeRowFromDomAnimated = function(row) {
		if (row && row.parentNode) {
			row.parentNode.removeChild(row);
		}
	};

	/**
	 * Remove from internal data
	 * @param {string|number} id - Row ID
	 */
	TableInstance.prototype._removeFromData = function(id) {
		var idField = this.config.idField || 'id';
		this.data = this.data.filter(function(item) {
			return item[idField] != id;
		});
		this.totalRecords = Math.max(0, this.totalRecords - 1);
	};

	/**
	 * Insert row with animation
	 * @param {Object} rowData - Row data
	 * @param {Object} options - Insert options
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.insertRowAnimated = function(rowData, options) {
		options = options || {};
		var position = options.position || 'top';
		var highlight = options.highlight !== false;

		var config = this._getAnimationConfig();
		var idField = this.config.idField || 'id';
		// Add to data
		if (position === 'top') {
			this.data.unshift(rowData);
		} else {
			this.data.push(rowData);
		}
		this.totalRecords++;

		// Create row
		var dataIndex = position === 'top' ? 0 : this.data.length - 1;
		var rowEl = this._renderRow(rowData, dataIndex).el;

		if (config.enabled) {
			// Start invisible
			D.one(rowEl)
				.classAdd(config.insertClass)
				.style({
					opacity: '0',
					transform: 'translateY(-10px)'
				});
		}

		// Insert into DOM
		if (position === 'top') {
			if (this.tbody && this.tbody.el && this.tbody.el.firstChild) {
				this.tbody.el.insertBefore(rowEl, this.tbody.el.firstChild);
			} else if (this.tbody && this.tbody.el) {
				this.tbody.el.appendChild(rowEl);
			}
		} else {
			if (this.tbody && this.tbody.el) {
				this.tbody.el.appendChild(rowEl);
			}
		}

		// Animate in
		if (config.enabled) {
			var self = this;
			// Force reflow
			void rowEl.offsetWidth;

			D.one(rowEl).style({
				transition: 'all ' + config.insertDuration + 'ms ease-out',
				opacity: '1',
				transform: 'translateY(0)'
			});

			setTimeout(function() {
				D.one(rowEl)
					.classRemove(config.insertClass)
					.style({ transition: '', transform: '' });

				// Highlight after insert animation
				if (highlight) {
					self.highlightRow(rowData[idField], 'create');
				}
			}, config.insertDuration);
		}

		// Apply responsive visibility to new row
		if (this.config.responsive) {
			var controlColumnVisible = this.hiddenColumns && this.hiddenColumns.length > 0;
			
			// Hide/show control cell based on whether there are hidden columns
			var controlCell = rowEl.querySelector('td.tabla-control-cell');
			if (controlCell) {
				if (controlColumnVisible) {
					controlCell.classList.remove('tabla-hidden');
				} else {
					controlCell.classList.add('tabla-hidden');
				}
			}
			
			// Hide columns that are responsively hidden
			if (this.hiddenColumns && this.hiddenColumns.length > 0) {
				var cells = rowEl.querySelectorAll('td');
				for (var c = 0; c < cells.length; c++) {
					var td = cells[c];
					var colIndex = parseInt(td.getAttribute('data-column-index'), 10);
					if (!isNaN(colIndex) && this.hiddenColumns.indexOf(colIndex) !== -1) {
						td.classList.add('tabla-hidden');
					}
				}
			}
		}

		// Update pagination and info
		this._updateInfo();
		this._updatePagination();

		return this;
	};

	/**
	 * Update row with animation
	 * @param {Object} rowData - Updated row data
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.updateRowAnimated = function(rowData) {
		var idField = this.config.idField || 'id';
		var id = rowData[idField];

		// Update data
		var index = this._findDataIndexById(id);
		if (index !== -1) {
			for (var key in rowData) {
				if (rowData.hasOwnProperty(key)) {
					this.data[index][key] = rowData[key];
				}
			}
		}

		// Update DOM
		var existingRow = this._findRowById(id);
		if (existingRow) {
			var newRow = this._renderRow(this.data[index] || rowData, index).el;

			// Copy over row index
			newRow.setAttribute('data-index', existingRow.getAttribute('data-index'));

			// Replace in DOM
			existingRow.parentNode.replaceChild(newRow, existingRow);

			// Highlight
			this.highlightRow(id, 'update');
		}

		return this;
	};

	/**
	 * Find data index by ID
	 * @param {string|number} id - Row ID
	 * @returns {number}
	 */
	TableInstance.prototype._findDataIndexById = function(id) {
		var idField = this.config.idField || 'id';
		for (var i = 0; i < this.data.length; i++) {
			if (this.data[i][idField] == id) {
				return i;
			}
		}
		return -1;
	};

	// =========================================================================
	// WebSocket Integration
	// =========================================================================

	/**
	 * Initialize WebSocket listeners
	 */
	TableInstance.prototype._initWebSocket = function() {
		if (!this.config.websocket || !this.config.websocket.enabled) return;

		var wsConfig = this.config.websocket;
		var events = wsConfig.events || {};
		var self = this;

		// Store event handlers for cleanup
		this._wsHandlers = {};

		// Create event
		if (events.create) {
			this._wsHandlers.create = function(data) {
				self._handleWebSocketCreate(data);
			};
			Bus.on(events.create, this._wsHandlers.create);
		}

		// Update event
		if (events.update) {
			this._wsHandlers.update = function(data) {
				self._handleWebSocketUpdate(data);
			};
			Bus.on(events.update, this._wsHandlers.update);
		}

		// Delete event
		if (events.delete) {
			this._wsHandlers.delete = function(data) {
				self._handleWebSocketDelete(data);
			};
			Bus.on(events.delete, this._wsHandlers.delete);
		}

		// Bulk refresh event
		if (events.refresh) {
			this._wsHandlers.refresh = function(data) {
				self.reload();
			};
			Bus.on(events.refresh, this._wsHandlers.refresh);
		}
	};

	/**
	 * Handle WebSocket create event
	 * @param {Object} data - Event data
	 */
	TableInstance.prototype._handleWebSocketCreate = function(data) {
		var rowData = this._extractRowData(data);
		if (!rowData) return;

		// Check if matches current filters
		if (this.config.websocket.filterCheck) {
			if (!this.config.websocket.filterCheck(rowData, this.getFilters())) {
				return;
			}
		}

		this.insertRowAnimated(rowData, {
			position: 'top',
			highlight: true
		});

		// Emit event
		this._emit('rowCreated', { data: rowData });
	};

	/**
	 * Handle WebSocket update event
	 * @param {Object} data - Event data
	 */
	TableInstance.prototype._handleWebSocketUpdate = function(data) {
		var rowData = this._extractRowData(data);
		if (!rowData) return;

		var idField = this.config.idField || 'id';
		var id = rowData[idField];

		// Check if row exists in current view
		var existingIndex = this._findDataIndexById(id);
		if (existingIndex === -1) {
			// Row not in current view - ignore
			return;
		}

		this.updateRowAnimated(rowData);

		// Emit event
		this._emit('rowUpdated', { data: rowData });
	};

	/**
	 * Handle WebSocket delete event
	 * @param {Object} data - Event data
	 */
	TableInstance.prototype._handleWebSocketDelete = function(data) {
		var idField = this.config.idField || 'id';
		var id = data[idField] || data.id || data;

		this.removeRowAnimated(id);

		// Emit event
		this._emit('rowDeleted', { id: id });
	};

	/**
	 * Extract row data from WebSocket message
	 * @param {Object} data - Event data
	 * @returns {Object|null}
	 */
	TableInstance.prototype._extractRowData = function(data) {
		// Handle nested data (e.g., { trade: {...} })
		var tableName = this.config.tableName;
		if (tableName && data[tableName]) {
			return data[tableName];
		}

		// Handle singular form (trades -> trade)
		var singular = tableName ? tableName.replace(/s$/, '') : null;
		if (singular && data[singular]) {
			return data[singular];
		}

		// Assume data is the row itself
		return data;
	};

	/**
	 * Cleanup WebSocket handlers
	 */
	TableInstance.prototype._destroyWebSocket = function() {
		if (!this._wsHandlers || !Bus) return;

		var events = this.config.websocket && this.config.websocket.events || {};

		if (events.create && this._wsHandlers.create) {
			Bus.off(events.create, this._wsHandlers.create);
		}
		if (events.update && this._wsHandlers.update) {
			Bus.off(events.update, this._wsHandlers.update);
		}
		if (events.delete && this._wsHandlers.delete) {
			Bus.off(events.delete, this._wsHandlers.delete);
		}
		if (events.refresh && this._wsHandlers.refresh) {
			Bus.off(events.refresh, this._wsHandlers.refresh);
		}

		this._wsHandlers = null;
	};

	// =========================================================================
	// Accessibility
	// =========================================================================

	/**
	 * Default accessibility configuration
	 */
	var DEFAULT_A11Y_CONFIG = {
		enabled: true,
		announceLoading: true,
		announceSort: true,
		announcePageChange: true,
		announceSelection: true,
		keyboardNavigation: true,
		ariaLabel: null,
		rowLabel: null
	};

	/**
	 * Get accessibility config
	 */
	TableInstance.prototype._getA11yConfig = function() {
		var config = {};
		for (var key in DEFAULT_A11Y_CONFIG) {
			if (DEFAULT_A11Y_CONFIG.hasOwnProperty(key)) {
				config[key] = DEFAULT_A11Y_CONFIG[key];
			}
		}
		var userConfig = this.config.accessibility || {};
		for (var uKey in userConfig) {
			if (userConfig.hasOwnProperty(uKey)) {
				config[uKey] = userConfig[uKey];
			}
		}
		return config;
	};

	/**
	 * Initialize accessibility features
	 */
	TableInstance.prototype._initAccessibility = function() {
		var a11yConfig = this._getA11yConfig();
		if (!a11yConfig.enabled) return;

		// Store current focus position
		this._focusedCell = { row: 0, col: 0 };
		this._focusTrapEnabled = false;

		// Add ARIA attributes
		this._addAriaAttributes();

		// Create live region for announcements
		this._createLiveRegion();

		// Init keyboard navigation
		if (a11yConfig.keyboardNavigation) {
			this._initKeyboardNavigation();
		}
	};

	/**
	 * Generate unique ID for ARIA relationships
	 */
	TableInstance.prototype._generateId = function(suffix) {
		var tableId = this.id || 'table-' + (this._instanceId || Date.now());
		return tableId + '-' + suffix;
	};

	/**
	 * Get table description for screen readers
	 */
	TableInstance.prototype._getTableDescription = function() {
		var visibleColumns = this.config.columns.filter(function(col) {
			return col.visible !== false;
		});

		return translate('table.description', 'Interactive data table with {count} columns. Use arrow keys to navigate cells. Press Enter to select a row. Press Space to toggle row selection.', { count: visibleColumns.length });
	};

	/**
	 * Add ARIA attributes to table structure
	 */
	TableInstance.prototype._addAriaAttributes = function() {
		var wrapper = this.wrapper;
		var table = this.tableEl ? this.tableEl.el : null;
		var a11yConfig = this._getA11yConfig();

		// Guard against missing table element
		if (!table) {
			if (this.config.debug) {
				logWarn('[Tabla] Cannot add ARIA attributes - table element not found');
			}
			return;
		}

		// Table role
		table.setAttribute('role', 'grid');
		table.setAttribute('aria-label', a11yConfig.ariaLabel || this.config.ariaLabel || (this.config.tableName ? translate('table.namedLabel', '{name} data table', { name: this.config.tableName }) : translate('table.label', 'Data table')));
		table.setAttribute('aria-describedby', this._generateId('description'));
		table.setAttribute('aria-busy', 'false');

		// Multi-select support
		if (this.config.selectable === 'multi' || (this.config.selection && this.config.selection.mode === 'multi')) {
			table.setAttribute('aria-multiselectable', 'true');
		}

		// Create description element
		var description = D.create('div')
			.attr('id', this._generateId('description'))
			.classAdd('tabla-sr-only')
			.text(this._getTableDescription());
		if (wrapper) {
			wrapper.prepend(description);
		}

		// Header row
		var headerRow = this.thead ? this.thead.el.querySelector('tr') : null;
		if (headerRow) {
			headerRow.setAttribute('role', 'row');

			var headerCells = headerRow.querySelectorAll('th');
			var self = this;
			headerCells.forEach(function(th, index) {
				th.setAttribute('role', 'columnheader');
				th.setAttribute('scope', 'col');
				th.setAttribute('aria-colindex', index + 1);

				// Create hidden column description
				var colDesc = D.create('span')
					.attr('id', self._generateId('col-' + index))
					.classAdd('tabla-sr-only')
					.text(th.textContent || translate('table.column', 'Column {n}', { n: index + 1 }));
				
				// Safely append - use native DOM if D.one returns null
				var thWrapper = D.one(th);
				if (thWrapper && thWrapper.append) {
					thWrapper.append(colDesc);
				} else if (colDesc.el) {
					th.appendChild(colDesc.el);
				}

				// Sortable columns
				if (th.classList.contains('sortable')) {
					th.setAttribute('aria-sort', 'none');
				}
			});
		}

		// Thead
		var thead = table.querySelector('thead');
		if (thead) {
			thead.setAttribute('role', 'rowgroup');
		}

		// Tbody
		var tbody = this.tbody ? this.tbody.el : null;
		if (tbody) {
			tbody.setAttribute('role', 'rowgroup');
		}
	};

	/**
	 * Update ARIA sort attribute
	 */
	TableInstance.prototype._updateAriaSortState = function() {
		var headerRow = this.thead ? this.thead.el.querySelector('tr') : null;
		if (!headerRow) return;

		var headerCells = headerRow.querySelectorAll('th[aria-sort]');
		var self = this;

		headerCells.forEach(function(th) {
			var columnData = th.getAttribute('data-column');
			var sortState = 'none';

			if (columnData === self.sortColumn) {
				sortState = self.sortDirection === 'asc' ? 'ascending' : 'descending';
			}

			th.setAttribute('aria-sort', sortState);
		});
	};

	/**
	 * Add ARIA attributes to data row
	 */
	TableInstance.prototype._addRowAriaAttributes = function(row, rowData, rowIndex) {
		var idField = this.config.idField || 'id';
		var rowId = rowData[idField];

		row.setAttribute('role', 'row');
		row.setAttribute('tabindex', rowIndex === 0 ? '0' : '-1');
		row.setAttribute('aria-rowindex', rowIndex + 1);

		// Selection state - check both legacy 'select' and 'selection' config
		var isSelectable = (this.config.selectable && this.config.selectable !== 'none') ||
		                   (this.config.selection && this.config.selection.mode !== 'none');
		if (isSelectable) {
			var isSelected = this.selectedIds && this.selectedIds.has(String(rowId));
			row.setAttribute('aria-selected', isSelected ? 'true' : 'false');
		}

		// Row label for screen readers
		var rowLabel = this._getRowLabel(rowData);
		if (rowLabel) {
			row.setAttribute('aria-label', rowLabel);
		}

		// Cell attributes
		var cells = row.querySelectorAll('td');
		var self = this;
		cells.forEach(function(td, cellIndex) {
			td.setAttribute('role', 'gridcell');
			td.setAttribute('aria-colindex', cellIndex + 1);
		});
	};

	/**
	 * Get row label from rowLabel config or generate from data
	 */
	TableInstance.prototype._getRowLabel = function(rowData) {
		var a11yConfig = this._getA11yConfig();

		if (typeof a11yConfig.rowLabel === 'function') {
			return a11yConfig.rowLabel(rowData);
		}

		if (typeof a11yConfig.rowLabel === 'string') {
			return this._getNestedValue(rowData, a11yConfig.rowLabel);
		}

		// Try common fields
		return rowData.name || rowData.title || rowData.label || null;
	};

	/**
	 * Update row selection ARIA state
	 */
	TableInstance.prototype._updateRowAriaSelection = function(row, isSelected) {
		if (row) {
			row.setAttribute('aria-selected', isSelected ? 'true' : 'false');
		}
	};

	// =========================================================================
	// Accessibility - Keyboard Navigation
	// =========================================================================

	/**
	 * Setup keyboard navigation
	 */
	TableInstance.prototype._initKeyboardNavigation = function() {
		var self = this;
		var tableEl = this.tableEl ? this.tableEl.el : null;
		var wrapperEl = this.wrapper ? this.wrapper.el : null;
		var containerEl = this.tableContainer ? this.tableContainer.el : null;
		if (!tableEl) {
			return;
		}

		// Main keyboard handler - attach to wrapper to ensure we capture all keyboard events
		// Events bubble up from focused rows -> tbody -> table -> container -> wrapper
		var a11yKeydownHandler = function(e) {
			var activeEl = document.activeElement;
			// Check if focus is within the table structure (table, container, or wrapper)
			var isInTable = (tableEl.contains(activeEl) || activeEl === tableEl);
			var isInContainer = (containerEl && (containerEl.contains(activeEl) || activeEl === containerEl));
			
			
			if (isInTable || isInContainer) {
				self._handleA11yKeyDown(e);
			}
		};
		
		// Attach to wrapper for better event capture
		var targetEl = wrapperEl || tableEl;
		targetEl.addEventListener('keydown', a11yKeydownHandler);
		this._cleanups.push(function() {
			targetEl.removeEventListener('keydown', a11yKeydownHandler);
		});

		// Click handler to update _focusedCell.row when user clicks a row
		var clickHandler = function(e) {
			var row = e.target.closest('tr[role="row"]');
			var tbodyEl = self.tbody ? self.tbody.el : null;
			if (row && tbodyEl && row.parentNode === tbodyEl) {
				var rows = Array.prototype.slice.call(tbodyEl.querySelectorAll('tr:not(.tabla-details-row)'));
				var index = rows.indexOf(row);
				if (index !== -1) {
					self._focusedCell.row = index;
				}
			}
		};
		targetEl.addEventListener('click', clickHandler);
		this._cleanups.push(function() {
			targetEl.removeEventListener('click', clickHandler);
		});

		// Focus management - use wrapper for consistent event handling
		var focusInHandler = function(e) {
			// Only handle if focus is on table element or inside it
			if (e.target === tableEl || tableEl.contains(e.target)) {
				self._handleFocusIn(e);
			}
		};
		targetEl.addEventListener('focusin', focusInHandler);
		this._cleanups.push(function() {
			targetEl.removeEventListener('focusin', focusInHandler);
		});

		// Clear focus styling when focus leaves table entirely
		var focusOutHandler = function(e) {
			// Check if focus is moving outside the wrapper
			if (!targetEl.contains(e.relatedTarget)) {
				self._clearFocusStyling();
			}
		};
		targetEl.addEventListener('focusout', focusOutHandler);
		this._cleanups.push(function() {
			targetEl.removeEventListener('focusout', focusOutHandler);
		});
	};

	/**
	 * Handle keyboard events for accessibility
	 */
	TableInstance.prototype._handleA11yKeyDown = function(e) {
		var key = e.key;
		var handled = false;
		var self = this;

		// Set keyboard navigation flag for arrow keys
		var isArrowKey = ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].indexOf(key) !== -1;
		if (isArrowKey) {
			this._keyboardNavigating = true;
			// Clear flag after navigation completes
			setTimeout(function() {
				self._keyboardNavigating = false;
			}, 50);
		}

		switch (key) {
			case 'ArrowDown':
				handled = this._moveFocus(1, 0);
				break;

			case 'ArrowUp':
				handled = this._moveFocus(-1, 0);
				break;

			case 'ArrowRight':
				handled = this._moveFocus(0, 1);
				break;

			case 'ArrowLeft':
				handled = this._moveFocus(0, -1);
				break;

			case 'Home':
				if (e.ctrlKey) {
					handled = this._focusFirstRow();
				} else {
					handled = this._focusFirstCell();
				}
				break;

			case 'End':
				if (e.ctrlKey) {
					handled = this._focusLastRow();
				} else {
					handled = this._focusLastCell();
				}
				break;

			case 'PageDown':
				handled = this._moveFocus(10, 0);
				break;

			case 'PageUp':
				handled = this._moveFocus(-10, 0);
				break;

			case 'Enter':
				handled = this._activateFocusedRow();
				break;

			case ' ':
				handled = this._toggleFocusedRowSelection();
				break;

			case 'a':
				if (e.ctrlKey || e.metaKey) {
					handled = this._selectAllRows();
				}
				break;

			case 'Escape':
				handled = this._clearSelectionAndFocus();
				break;
		}

		if (handled) {
			e.preventDefault();
			e.stopPropagation();
		}
	};

	/**
	 * Move focus by delta rows/columns
	 */
	TableInstance.prototype._moveFocus = function(rowDelta, colDelta) {
		var rows = this.tbody && this.tbody.el ? this.tbody.el.querySelectorAll('tr:not(.tabla-details-row)') : [];
		if (rows.length === 0) return false;

		var newRow = Math.max(0, Math.min(rows.length - 1, this._focusedCell.row + rowDelta));
		var numCols = this.config.columns.filter(function(c) { return c.visible !== false; }).length;
		var newCol = Math.max(0, Math.min(numCols - 1, this._focusedCell.col + colDelta));

		this._setFocus(newRow, newCol);
		return true;
	};

	/**
	 * Set focus to specific cell
	 */
	TableInstance.prototype._setFocus = function(rowIndex, colIndex) {
		var rows = this.tbody && this.tbody.el ? this.tbody.el.querySelectorAll('tr:not(.tabla-details-row)') : [];
		if (rowIndex < 0 || rowIndex >= rows.length) return;

		// Set flag to prevent _handleFocusIn from interfering
		this._settingFocus = true;

		// Remove focus from previous
		var prevRow = rows[this._focusedCell.row];
		if (prevRow) {
			prevRow.setAttribute('tabindex', '-1');
			D.one(prevRow).classRemove('tabla-row-focused');
		}

		// Update focus position
		this._focusedCell.row = rowIndex;
		this._focusedCell.col = colIndex;

		// Set focus on new row
		var newRow = rows[rowIndex];
		var self = this;
		if (newRow) {
			newRow.setAttribute('tabindex', '0');
			D.one(newRow).classAdd('tabla-row-focused');
			newRow.focus();

			// Scroll into view if needed
			this._scrollRowIntoView(newRow);

			// Announce for screen readers
			this._announceRow(newRow, rowIndex);
		}

		// Clear flag after a tick to allow focusin to complete
		setTimeout(function() {
			self._settingFocus = false;
		}, 0);
	};

	/**
	 * Clear focus styling from all rows (when focus leaves table)
	 */
	TableInstance.prototype._clearFocusStyling = function() {
		var tbodyEl = this.tbody ? this.tbody.el : null;
		if (!tbodyEl) return;
		
		var rows = tbodyEl.querySelectorAll('.tabla-row-focused');
		rows.forEach(function(row) {
			D.one(row).classRemove('tabla-row-focused');
		});
	};

	/**
	 * Scroll row into view
	 */
	TableInstance.prototype._scrollRowIntoView = function(row) {
		if (!row) return;

		var wrapperEl = this.wrapper ? this.wrapper.el : null;
		if (!wrapperEl) return;
		
		var rowRect = row.getBoundingClientRect();
		var wrapperRect = wrapperEl.getBoundingClientRect();

		// Check if row is above visible area
		if (rowRect.top < wrapperRect.top) {
			row.scrollIntoView({ block: 'start', behavior: 'smooth' });
		}
		// Check if row is below visible area
		else if (rowRect.bottom > wrapperRect.bottom) {
			row.scrollIntoView({ block: 'end', behavior: 'smooth' });
		}
	};

	/**
	 * Focus first row
	 */
	TableInstance.prototype._focusFirstRow = function() {
		this._setFocus(0, this._focusedCell.col);
		return true;
	};

	/**
	 * Focus last row
	 */
	TableInstance.prototype._focusLastRow = function() {
		var rows = this.tbody && this.tbody.el ? this.tbody.el.querySelectorAll('tr:not(.tabla-details-row)') : [];
		this._setFocus(rows.length - 1, this._focusedCell.col);
		return true;
	};

	/**
	 * Focus first cell in current row
	 */
	TableInstance.prototype._focusFirstCell = function() {
		this._setFocus(this._focusedCell.row, 0);
		return true;
	};

	/**
	 * Focus last cell in current row
	 */
	TableInstance.prototype._focusLastCell = function() {
		var numCols = this.config.columns.filter(function(c) { return c.visible !== false; }).length;
		this._setFocus(this._focusedCell.row, numCols - 1);
		return true;
	};

	/**
	 * Activate focused row (trigger row click)
	 */
	TableInstance.prototype._activateFocusedRow = function() {
		var rows = this.tbody && this.tbody.el ? this.tbody.el.querySelectorAll('tr:not(.tabla-details-row)') : [];
		var row = rows[this._focusedCell.row];
		if (!row) return false;

		var rowIndex = parseInt(row.getAttribute('data-index'), 10);
		var rowData = this.data[rowIndex];

		if (rowData && typeof this.config.onRowClick === 'function') {
			this.config.onRowClick(rowData, row);
		}

		return true;
	};

	/**
	 * Toggle selection of focused row
	 */
	TableInstance.prototype._toggleFocusedRowSelection = function() {
		var rows = this.tbody && this.tbody.el ? this.tbody.el.querySelectorAll('tr:not(.tabla-details-row)') : [];
		var row = rows[this._focusedCell.row];
		if (!row) return false;

		var id = row.getAttribute('data-id');
		if (id) {
			var isSelected = this._selectedIds.indexOf(id) !== -1;
			if (isSelected) {
				this._deselectRow(id, row);
			} else {
				this._selectRow(id, row);
			}
		}

		return true;
	};

	/**
	 * Select all rows (Ctrl+A)
	 */
	TableInstance.prototype._selectAllRows = function() {
		if (this.config.selection && this.config.selection.mode === 'multi') {
			this.selectAll();
			return true;
		}
		return false;
	};

	/**
	 * Clear selection, focus styling, and exit table focus
	 */
	TableInstance.prototype._clearSelectionAndFocus = function() {
		var self = this;
		
		// Clear row focus styling
		this._clearFocusStyling();
		
		// Reset focused cell tracking
		this._focusedCell = { row: 0, col: 0 };
		
		// Remove tabindex from all rows, reset to first row
		var tbodyEl = this.tbody ? this.tbody.el : null;
		if (tbodyEl) {
			var rows = tbodyEl.querySelectorAll('tr:not(.tabla-details-row)');
			rows.forEach(function(row, index) {
				row.setAttribute('tabindex', index === 0 ? '0' : '-1');
			});
		}
		
		// Temporarily remove focusable elements in wrapper from tab order
		// EXCEPT for footer (pagination) which should remain tabbable
		var wrapperEl = this.wrapper ? this.wrapper.el : null;
		if (wrapperEl) {
			var focusableSelector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
			var focusables = wrapperEl.querySelectorAll(focusableSelector);
			var originalTabindexes = [];
			
			focusables.forEach(function(el, i) {
				// Skip elements inside the footer (pagination, info)
				if (el.closest('.tabla-footer')) {
					return;
				}
				originalTabindexes.push({
					el: el,
					tabindex: el.getAttribute('tabindex')
				});
				el.setAttribute('tabindex', '-1');
			});
			
			// Restore all tabindexes after 5 seconds
			setTimeout(function() {
				originalTabindexes.forEach(function(item) {
					if (item.tabindex === null) {
						item.el.removeAttribute('tabindex');
					} else {
						item.el.setAttribute('tabindex', item.tabindex);
					}
				});
			}, 5000);
		}
		
		// Blur the active element to exit table
		if (document.activeElement) {
			document.activeElement.blur();
		}
		
		return true;
	};

	// =========================================================================
	// Accessibility - Screen Reader Announcements
	// =========================================================================

	/**
	 * Create live region for announcements
	 */
	TableInstance.prototype._createLiveRegion = function() {
		var liveRegion = D.create('div')
			.attr('id', this._generateId('live'))
			.attr('role', 'status')
			.attr('aria-live', 'polite')
			.attr('aria-atomic', 'true')
			.classAdd('tabla-sr-only');

		if (this.wrapper) {
			this.wrapper.append(liveRegion);
		}
		this._liveRegion = liveRegion.el;
	};

	/**
	 * Announce message to screen readers
	 */
	TableInstance.prototype._announce = function(message) {
		if (!this._liveRegion) return;

		// Clear then set (forces announcement)
		this._liveRegion.textContent = '';

		var self = this;
		setTimeout(function() {
			// Check if still valid (table may have been destroyed)
			if (self._liveRegion) {
				self._liveRegion.textContent = message;
			}
		}, 50);
	};

	/**
	 * Announce row information
	 */
	TableInstance.prototype._announceRow = function(row, rowIndex) {
		var announcement = translate('table.row', 'Row {n}', { n: rowIndex + 1 });

		// Add row label if available
		var dataIndex = parseInt(row.getAttribute('data-index'), 10);
		var rowData = this.data[dataIndex];
		if (rowData) {
			var label = this._getRowLabel(rowData);
			if (label) {
				announcement += ', ' + label;
			}
		}

		// Add selection state
		if (row.getAttribute('aria-selected') === 'true') {
			announcement += ', ' + translate('table.selectedWord', 'selected');
		}

		this._announce(announcement);
	};

	/**
	 * Announce data loading
	 */
	TableInstance.prototype._announceLoading = function() {
		var a11yConfig = this._getA11yConfig();
		if (!a11yConfig.announceLoading) return;

		var tableEl = this.tableEl ? this.tableEl.el : null;
		if (tableEl) tableEl.setAttribute('aria-busy', 'true');
		this._announce(translate('table.loading', 'Loading data, please wait'));
	};

	/**
	 * Announce data loaded
	 */
	TableInstance.prototype._announceDataLoaded = function() {
		var a11yConfig = this._getA11yConfig();
		if (!a11yConfig.announceLoading) return;

		var tableEl = this.tableEl ? this.tableEl.el : null;
		if (tableEl) tableEl.setAttribute('aria-busy', 'false');

		var message = translate('table.liveLoaded', { one: '{count} item loaded', other: '{count} items loaded' }, { count: this.totalRecords });

		if (this.searchQuery) {
			message += ', ' + translate('table.filteredBy', 'filtered by "{query}"', { query: this.searchQuery });
		}

		// (this.pageLength is the method)
		if (this.config.serverSide && this.config.paging && this._totalKnown && this._pagingType !== 'loadmore') {
			message += ', ' + translate('table.showingPage', 'showing page {page} of {total}', { page: this.currentPage, total: this._getTotalPages() });
		}

		this._announce(message);
	};

	/**
	 * Announce selection change
	 */
	TableInstance.prototype._announceSelectionChange = function() {
		var a11yConfig = this._getA11yConfig();
		if (!a11yConfig.announceSelection) return;

		var count = this._selectedIds ? this._selectedIds.length : 0;
		var message = count === 0
			? translate('table.noneSelected', 'No items selected')
			: translate('table.countSelected', { one: '{count} item selected', other: '{count} items selected' }, { count: count });

		this._announce(message);
	};

	/**
	 * Announce sort change
	 */
	TableInstance.prototype._announceSortChange = function(columnTitle, direction) {
		var a11yConfig = this._getA11yConfig();
		if (!a11yConfig.announceSort) return;

		var message = direction === 'asc'
			? translate('table.sortedAsc', 'Sorted by {column} ascending', { column: columnTitle })
			: translate('table.sortedDesc', 'Sorted by {column} descending', { column: columnTitle });
		this._announce(message);
	};

	/**
	 * Announce page change
	 */
	TableInstance.prototype._announcePageChange = function() {
		var a11yConfig = this._getA11yConfig();
		if (!a11yConfig.announcePageChange) return;

		// the pages of the rows the search and filters leave, not of every row; and not
		// this.pageLength, the method
		var message = this._totalKnown ?
			translate('pagination.pageOf', 'Page {page} of {total}', { page: this.currentPage, total: this._getTotalPages() }) :
			translate('pagination.page', 'Page {page}', { page: this.currentPage });
		this._announce(message);
	};

	// =========================================================================
	// Accessibility - Focus Management
	// =========================================================================

	/**
	 * Handle focus entering table
	 */
	TableInstance.prototype._handleFocusIn = function(e) {
		// Skip if _setFocus is handling focus programmatically
		if (this._settingFocus) {
			return;
		}

		var tableEl = this.tableEl ? this.tableEl.el : null;
		var tbodyEl = this.tbody ? this.tbody.el : null;
		
		// If focus landed on the table element itself (via Tab), move to first row
		if (e.target === tableEl && tbodyEl) {
			var rows = tbodyEl.querySelectorAll('tr:not(.tabla-details-row)');
			if (rows.length > 0) {
				// Focus the previously focused row, or first row
				var targetRow = Math.min(this._focusedCell.row, rows.length - 1);
				targetRow = Math.max(0, targetRow);
				// Use setTimeout to avoid re-triggering focusin immediately
				var self = this;
				setTimeout(function() {
					self._setFocus(targetRow, self._focusedCell.col);
				}, 0);
				return;
			}
		}
		
		// Track which row received focus - only for styling purposes
		// IMPORTANT: Don't update _focusedCell.row here - it causes race conditions with keyboard nav
		// _setFocus is the sole source of truth for _focusedCell.row
		// Click handling is done via a separate click listener
		var row = e.target.closest('tr[role="row"]');
		if (row && row.parentNode === tbodyEl) {
			// Just update focus styling - don't touch _focusedCell.row
			D.one(row).classAdd('tabla-row-focused');
			// Remove from other rows
			var allRows = tbodyEl.querySelectorAll('tr:not(.tabla-details-row)');
			allRows.forEach(function(r) {
				if (r !== row) {
					D.one(r).classRemove('tabla-row-focused');
				}
			});
		}
	};

	/**
	 * Restore focus after data reload
	 */
	TableInstance.prototype._restoreFocus = function() {
		// Guard: ensure _focusedCell is initialized
		if (!this._focusedCell) {
			this._focusedCell = { row: 0, col: 0 };
		}
		
		var tbodyEl = this.tbody ? this.tbody.el : null;
		if (!tbodyEl) return;
		
		var rows = tbodyEl.querySelectorAll('tr:not(.tabla-details-row)');
		if (rows.length === 0) return;

		// Clamp focus position to valid range
		this._focusedCell.row = Math.min(this._focusedCell.row, rows.length - 1);
		this._focusedCell.row = Math.max(0, this._focusedCell.row);

		// Only restore if table had focus before
		var tableEl = this.tableEl ? this.tableEl.el : null;
		if (tableEl && (document.activeElement === tableEl || tableEl.contains(document.activeElement))) {
			this._setFocus(this._focusedCell.row, this._focusedCell.col);
		}
	};

	/**
	 * Focus trap for modal context
	 */
	TableInstance.prototype.trapFocus = function(enabled) {
		this._focusTrapEnabled = enabled;
		var tableEl = this.tableEl ? this.tableEl.el : null;
		if (!tableEl) return;

		if (enabled) {
			var self = this;
			this._focusTrapHandler = function(e) {
				self._handleFocusTrap(e);
			};
			tableEl.addEventListener('keydown', this._focusTrapHandler);
		} else if (this._focusTrapHandler) {
			tableEl.removeEventListener('keydown', this._focusTrapHandler);
			this._focusTrapHandler = null;
		}
	};

	/**
	 * Handle focus trap Tab key
	 */
	TableInstance.prototype._handleFocusTrap = function(e) {
		if (e.key !== 'Tab') return;

		var wrapperEl = this.wrapper ? this.wrapper.el : null;
		if (!wrapperEl) return;
		
		var focusableElements = wrapperEl.querySelectorAll(
			'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), ' +
			'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
		);

		var firstFocusable = focusableElements[0];
		var lastFocusable = focusableElements[focusableElements.length - 1];

		if (e.shiftKey && document.activeElement === firstFocusable) {
			lastFocusable.focus();
			e.preventDefault();
		} else if (!e.shiftKey && document.activeElement === lastFocusable) {
			firstFocusable.focus();
			e.preventDefault();
		}
	};

	/**
	 * Cleanup accessibility handlers
	 */
	TableInstance.prototype._destroyAccessibility = function() {
		if (this._focusTrapHandler) {
			var tableEl = this.tableEl ? this.tableEl.el : null;
			if (tableEl) tableEl.removeEventListener('keydown', this._focusTrapHandler);
			this._focusTrapHandler = null;
		}

		if (this._liveRegion && this._liveRegion.parentNode) {
			this._liveRegion.parentNode.removeChild(this._liveRegion);
			this._liveRegion = null;
		}
	};

	// =========================================================================
	// Public API - Conditional Formatting
	// =========================================================================

	/**
	 * Add formatting rule dynamically
	 */
	TableInstance.prototype.addFormattingRule = function(rule) {
		if (!this._formattingRules) {
			this._formattingRules = [];
		}

		this._formattingRules.push(rule);
		this._clearFormattingCache();
		this._loadData();

		return this;
	};

	/**
	 * Remove formatting rule by ID
	 */
	TableInstance.prototype.removeFormattingRule = function(ruleId) {
		if (!this._formattingRules) return this;

		this._formattingRules = this._formattingRules.filter(function(r) {
			return r.id !== ruleId;
		});

		this._clearFormattingCache();
		this._loadData();

		return this;
	};

	/**
	 * Update existing rule
	 */
	TableInstance.prototype.updateFormattingRule = function(ruleId, updates) {
		if (!this._formattingRules) return this;

		for (var i = 0; i < this._formattingRules.length; i++) {
			if (this._formattingRules[i].id === ruleId) {
				for (var key in updates) {
					if (updates.hasOwnProperty(key)) {
						this._formattingRules[i][key] = updates[key];
					}
				}
				break;
			}
		}

		this._clearFormattingCache();
		this._loadData();

		return this;
	};

	/**
	 * Get all formatting rules
	 */
	TableInstance.prototype.getFormattingRules = function() {
		return this._formattingRules ? this._formattingRules.slice() : [];
	};

	/**
	 * Clear all formatting rules
	 */
	TableInstance.prototype.clearFormattingRules = function() {
		this._formattingRules = [];
		this._clearFormattingCache();
		this._loadData();

		return this;
	};

	/**
	 * Enable/disable a formatting rule
	 */
	TableInstance.prototype.setFormattingRuleEnabled = function(ruleId, enabled) {
		if (!this._formattingRules) return this;

		for (var i = 0; i < this._formattingRules.length; i++) {
			if (this._formattingRules[i].id === ruleId) {
				this._formattingRules[i].enabled = enabled;
				break;
			}
		}

		this._loadData();

		return this;
	};

	// =========================================================================
	// Public API - Sorting
	// =========================================================================

	/**
	 * Get or set sort order
	 * @param {Array} [newOrder] - Array of [columnIndex, direction] or [[col, dir], ...]
	 * @returns {Array|this}
	 */
	TableInstance.prototype.order = function(newOrder) {
		// Getter
		if (newOrder === undefined) {
			return this.sortOrder.map(function(s) {
				return [s.column, s.dir];
			});
		}

		// Setter
		this.sortOrder = [];
		var self = this;

		if (Array.isArray(newOrder)) {
			// Single order like [0, 'asc'] or multi like [[0, 'asc'], [1, 'desc']]
			var orders = Array.isArray(newOrder[0]) ? newOrder : [newOrder];

			orders.forEach(function(o) {
				if (Array.isArray(o) && o.length >= 2) {
					self.sortOrder.push({
						column: o[0],
						dir: o[1] || 'asc'
					});
				}
			});
		}

		this._updateSortIndicators();
		this._loadData();

		return this;
	};

	/**
	 * Clear all sorting
	 */
	TableInstance.prototype.clearSort = function() {
		this.sortOrder = [];
		this._updateSortIndicators();
		this._loadData();
		return this;
	};

	// =========================================================================
	// Public API - Selection Methods
	// =========================================================================

	/**
	 * Get selected row IDs
	 * @returns {Array} Selected IDs
	 */
	TableInstance.prototype.getSelectedIds = function() {
		return Array.from(this.selectedIds);
	};

	/**
	 * Get selected row data
	 * @returns {Array} Selected row objects
	 */
	TableInstance.prototype.getSelectedData = function() {
		var self = this;
		return this.data.filter(function(row) {
			return self.selectedIds.has(String(self._rowKey(row)));
		});
	};

	/**
	 * Select rows by ID
	 * @param {Array|string|number} ids - ID(s) to select
	 * @returns {this}
	 */
	TableInstance.prototype.select = function(ids) {
		var self = this;
		var idArray = Array.isArray(ids) ? ids : [ids];

		// Filter to only IDs that exist in data
		var validIds = idArray.filter(function(id) {
			return self._getRowDataById(id) !== null;
		});

		// In single selection mode, clear previous selection first
		if (this.config.selectable === 'single') {
			this.selectedIds.clear();
			// Only select the last valid ID in the array for single mode
			if (validIds.length > 0) {
				this.selectedIds.add(String(validIds[validIds.length - 1]));
			}
		} else {
			validIds.forEach(function(id) {
				self.selectedIds.add(String(id));
			});
		}

		this._updateSelectionUI();
		this._emitSelectionChange();
		return this;
	};

	/**
	 * Deselect rows by ID
	 * @param {Array|string|number} ids - ID(s) to deselect
	 * @returns {this}
	 */
	TableInstance.prototype.deselect = function(ids) {
		var self = this;
		var idArray = Array.isArray(ids) ? ids : [ids];

		// Track deselected data for callback
		var deselectedData = [];

		idArray.forEach(function(id) {
			var strId = String(id);
			if (self.selectedIds.has(strId)) {
				var rowData = self._getRowDataById(id);
				if (rowData) {
					deselectedData.push(rowData);
				}
				self.selectedIds.delete(strId);
			}
		});

		this._updateSelectionUI();
		this._emitSelectionChange();

		// Fire onDeselect callback if rows were actually deselected
		if (deselectedData.length > 0 && typeof this.config.onDeselect === 'function') {
			this.config.onDeselect(deselectedData, this);
		}

		return this;
	};

	/**
	 * Select all rows
	 * @returns {this}
	 */
	TableInstance.prototype.selectAll = function() {
		this._handleSelectAll(true);
		return this;
	};

	/**
	 * Deselect all rows
	 * @returns {this}
	 */
	TableInstance.prototype.deselectAll = function() {
		this._clearSelection();
		return this;
	};

	/**
	 * Toggle selection for row
	 * @param {string|number} id - Row ID
	 * @returns {this}
	 */
	TableInstance.prototype.toggleSelect = function(id) {
		if (this.selectedIds.has(String(id))) {
			this.deselect(id);
		} else {
			this.select(id);
		}
		return this;
	};

	// =========================================================================
	// Public API - Context Menu Methods
	// =========================================================================

	/**
	 * Programmatically show context menu for a row
	 * @param {string|number} rowId - Row ID
	 * @param {number} x - X coordinate
	 * @param {number} y - Y coordinate
	 * @returns {this}
	 */
	TableInstance.prototype.showContextMenu = function(rowId, x, y) {
		if (!this._contextMenuConfig || !this._contextMenuConfig.enabled) return this;

		var row = this._getRowDataById(rowId);
		if (!row) return this;

		var selectedRows = this.getSelectedData();
		var items = this._buildContextMenuItems(row, selectedRows);

		this._openContextMenu(x, y, items, row, selectedRows);

		return this;
	};

	/**
	 * Close any open context menu
	 * @returns {this}
	 */
	TableInstance.prototype.closeContextMenu = function() {
		if (this._activeContextMenu) {
			this._activeContextMenu.close();
			this._activeContextMenu = null;
		}
		this._clearContextMenuActiveRow();
		return this;
	};

	/**
	 * Add context menu item dynamically
	 * @param {Object} item - Menu item configuration
	 * @returns {this}
	 */
	TableInstance.prototype.addContextMenuItem = function(item) {
		if (!this._contextMenuConfig) return this;

		if (!this._contextMenuConfig.items) {
			this._contextMenuConfig.items = [];
		}

		this._contextMenuConfig.items.push(item);

		return this;
	};

	/**
	 * Remove context menu item by ID
	 * @param {string} itemId - Item ID to remove
	 * @returns {this}
	 */
	TableInstance.prototype.removeContextMenuItem = function(itemId) {
		if (!this._contextMenuConfig || !this._contextMenuConfig.items) return this;

		this._contextMenuConfig.items = this._contextMenuConfig.items.filter(function(item) {
			return item.id !== itemId;
		});

		return this;
	};

	/**
	 * Enable/disable context menu
	 * @param {boolean} enabled - Enable state
	 * @returns {this}
	 */
	TableInstance.prototype.setContextMenuEnabled = function(enabled) {
		if (this._contextMenuConfig) {
			this._contextMenuConfig.enabled = enabled;
		}
		return this;
	};

	// =========================================================================
	// Public API - Filter Methods
	// =========================================================================

	/**
	 * Set filter value programmatically
	 * @param {string} filterName - Filter identifier (param name)
	 * @param {*} value - Filter value
	 * @returns {this}
	 */
	TableInstance.prototype.setFilter = function(filterName, value) {
		if (!this.config.extraAjaxData) {
			this.config.extraAjaxData = {};
		}
		this.config.extraAjaxData[filterName] = value;
		this.currentPage = 1;
		this._loadData();
		return this;
	};

	/**
	 * Clear a specific filter
	 * @param {string} filterName - Filter identifier (param name)
	 * @returns {this}
	 */
	TableInstance.prototype.clearFilter = function(filterName) {
		if (this.config.extraAjaxData) {
			delete this.config.extraAjaxData[filterName];
		}
		this.currentPage = 1;
		this._loadData();
		return this;
	};

	/**
	 * Clear all filters
	 * @returns {this}
	 */
	TableInstance.prototype.clearAllFilters = function() {
		var self = this;

		// Clear extraAjaxData
		if (this.config.extraAjaxData) {
			var keys = Object.keys(this.config.extraAjaxData);
			for (var i = 0; i < keys.length; i++) {
				delete this.config.extraAjaxData[keys[i]];
			}
		}

		// Reset date range picker
		if (this._dateRangePicker && this._dateRangePicker.setRange) {
			var defaultRange = this._getDefaultDateRange('last7days');
			this._dateRangePicker.setRange(defaultRange.start, defaultRange.end);
		}

		// Reset the client filter: the page's combo box, or the select itself
		if (this._clientFilterEl) {
			var instance = adapters.comboBox && adapters.comboBox.getInstance ? adapters.comboBox.getInstance(this._clientFilterEl) : null;
			if (instance && instance.clear) {
				instance.clear();
			} else if (this._clientFilterEl.tagName === 'SELECT') {
				Array.prototype.forEach.call(this._clientFilterEl.options, function(option) {
					option.selected = false;
				});
				if (!this._clientFilterEl.multiple) {
					this._clientFilterEl.selectedIndex = 0;
				}
			}
		}

		if (this._customFilters) {
			for (var j = 0; j < this._customFilters.length; j++) {
				var f = this._customFilters[j];
				var comboInstance = adapters.comboBox && adapters.comboBox.getInstance ? adapters.comboBox.getInstance(f.element) : null;
				if (comboInstance && comboInstance.clear) {
					comboInstance.clear();
				} else if (f.element.tagName === 'SELECT') {
					f.element.selectedIndex = 0;
				} else if (f.element.tagName === 'INPUT') {
					f.element.value = '';
				}
			}
		}

		// Clear search
		this.clearSearch();

		this._loadData();
		return this;
	};

	/**
	 * Get current filter values
	 * @returns {Object} Current filter values from extraAjaxData
	 */
	TableInstance.prototype.getFilters = function() {
		var result = {};
		if (this.config.extraAjaxData) {
			var keys = Object.keys(this.config.extraAjaxData);
			for (var i = 0; i < keys.length; i++) {
				result[keys[i]] = this.config.extraAjaxData[keys[i]];
			}
		}
		return result;
	};

	// =========================================================================
	// Compatibility Methods
	// =========================================================================

	/**
	 * Bind a search input outside the table to its search
	 * @param {string} searchInputSelector - Selector for search input
	 */
	TableInstance.prototype.setupGlobalSearch = function(searchInputSelector) {
		var input = document.querySelector(searchInputSelector);
		if (!input) return;

		var self = this;
		input.addEventListener('keyup', function() {
			self.search(input.value);
		});
	};

	/**
	 * Setup date range filter (compatibility)
	 * @param {string} dateRangeSelector - Selector for date range picker
	 * @param {string} columnSelectSelector - Selector for column select
	 * @param {Object} extraAjaxData - Extra AJAX data (unused, for compatibility)
	 * @param {Array} dateColumns - Array of column definitions
	 */
	TableInstance.prototype.setupDateRangeFilter = function(dateRangeSelector, columnSelectSelector, extraAjaxData, dateColumns) {
		this._initDateRangeFilter({
			selector: dateRangeSelector,
			columnSelector: columnSelectSelector,
			columns: dateColumns
		});
	};

	/**
	 * Setup client filter (compatibility)
	 * @param {string} selectSelector - Selector for client select
	 * @param {Object} extraAjaxData - Extra AJAX data (unused, for compatibility)
	 */
	TableInstance.prototype.setupClientFilter = function(selectSelector, extraAjaxData) {
		this._initClientFilter({
			selector: selectSelector,
			paramName: 'client_id',
			mode: 'multi',
			remote: {
				url: '/api/clients',
				searchParam: 'search',
				transform: function(client) {
					return { id: client.id, name: client.name + ' (' + client.code + ')' };
				}
			}
		});
	};

	// =========================================================================
	// Public API - Advanced Filter Methods
	// =========================================================================

	/**
	 * Open advanced filter modal
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.openAdvancedFilter = function() {
		if (this._advancedFilter) {
			this._advancedFilter.open();
		}
		return this;
	};

	/**
	 * Get current advanced filter parameters
	 * @returns {Object}
	 */
	TableInstance.prototype.getAdvancedFilters = function() {
		if (this._advancedFilter && this._advancedFilter.getParams) {
			return this._advancedFilter.getParams();
		}

		// Fallback: return filter fields from extraAjaxData
		var result = {};
		var self = this;
		if (this.config.advancedFilter && this.config.advancedFilter.fields) {
			var fields = this.config.advancedFilter.fields;
			var allFields = [].concat(
				fields.multiSelect || [],
				fields.range || [],
				fields.date || []
			);

			allFields.forEach(function(field) {
				if (self.config.extraAjaxData[field] !== undefined) {
					result[field] = self.config.extraAjaxData[field];
				}
				// Include range suffixes
				['_min', '_max', '_from', '_to'].forEach(function(suffix) {
					var key = field + suffix;
					if (self.config.extraAjaxData[key] !== undefined) {
						result[key] = self.config.extraAjaxData[key];
					}
				});
			});
		}
		return result;
	};

	/**
	 * Set advanced filter parameters programmatically
	 * @param {Object} params - Filter parameters
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.setAdvancedFilters = function(params) {
		if (this._advancedFilter && this._advancedFilter.loadFromParams) {
			this._advancedFilter.loadFromParams(params);
		} else {
			this._applyAdvancedFilters(params);
		}
		return this;
	};

	/**
	 * Clear all advanced filters
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.clearAdvancedFilters = function() {
		if (this._advancedFilter) {
			this._advancedFilter.clearFilters();
		}
		this._clearAdvancedFilters();
		return this;
	};

	/**
	 * Save current filters as template
	 * @param {string} name - Template name
	 * @returns {Promise}
	 */
	TableInstance.prototype.saveFilterTemplate = function(name) {
		if (this._advancedFilter && this._advancedFilter.saveFilter) {
			return this._advancedFilter.saveFilter(name);
		}
		return Promise.reject(new Error('AdvancedFilter not initialized'));
	};

	/**
	 * Load filter template by name
	 * @param {string} name - Template name
	 * @returns {Promise}
	 */
	TableInstance.prototype.loadFilterTemplate = function(name) {
		if (this._advancedFilter && this._advancedFilter.loadSavedFilter) {
			return this._advancedFilter.loadSavedFilter(name);
		}
		return Promise.reject(new Error('AdvancedFilter not initialized'));
	};

	/**
	 * Get shareable filter URL
	 * @returns {string}
	 */
	TableInstance.prototype.getFilterUrl = function() {
		var params = this.getAdvancedFilters();
		var encoded = btoa(JSON.stringify(params));
		return window.location.origin + window.location.pathname + '#filter=' + encoded;
	};

	/**
	 * Copy filter URL to clipboard
	 * @returns {Promise}
	 */
	TableInstance.prototype.copyFilterUrl = function() {
		var url = this.getFilterUrl();
		var self = this;

		if (navigator.clipboard && navigator.clipboard.writeText) {
			return navigator.clipboard.writeText(url).then(function() {
				if (Announce) {
					Announce.polite(translate('table.urlCopied', 'Filter URL copied to clipboard'));
				}
				self._emit('filterUrlCopied', { url: url });
			});
		}

		// Fallback for older browsers
		var textarea = document.createElement('textarea');
		textarea.value = url;
		textarea.style.position = 'fixed';
		textarea.style.opacity = '0';
		document.body.appendChild(textarea);
		textarea.select();
		try {
			document.execCommand('copy');
			if (Announce) {
				Announce.polite(translate('table.urlCopied', 'Filter URL copied to clipboard'));
			}
			this._emit('filterUrlCopied', { url: url });
		} catch (e) {
			logWarn('[Tabla] Failed to copy URL:', e);
		}
		document.body.removeChild(textarea);
		return Promise.resolve();
	};

	// =========================================================================
	// Public API - Column Profile Methods
	// =========================================================================

	/**
	 * Get all column profiles
	 * @returns {Array}
	 */
	TableInstance.prototype.getProfiles = function() {
		return this._columnProfiles ? this._columnProfiles.profiles.slice() : [];
	};

	/**
	 * Get active profile
	 * @returns {Object|null}
	 */
	TableInstance.prototype.getActiveProfile = function() {
		return this._columnProfiles ? this._columnProfiles.activeProfile : null;
	};

	/**
	 * Apply profile by name
	 * @param {string} profileName - Profile name
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.applyProfile = function(profileName) {
		this._applyProfileByName(profileName);
		return this;
	};

	/**
	 * Save current column state as profile
	 * @param {string} name - Profile name
	 * @param {string} [description] - Profile description
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.saveProfile = function(name, description) {
		var self = this;

		var visibleColumns = this.config.columns
			.filter(function(col) { return self._isColumnVisible(col.data); })
			.map(function(col) { return col.data; });

		this._addProfile({
			name: name,
			description: description || '',
			columns: visibleColumns,
			columnWidths: this._getColumnWidths(),
			columnOrder: this._getColumnOrder()
		});

		return this;
	};

	/**
	 * Delete a profile by name
	 * @param {string} name - Profile name
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.deleteProfile = function(name) {
		if (!this._columnProfiles) return this;

		this._columnProfiles.profiles = this._columnProfiles.profiles.filter(function(p) {
			return p.name !== name || p.predefined;
		});

		this._saveProfilesToStorage();
		this._rebuildProfileMenu();

		return this;
	};

	/**
	 * Export profiles as JSON
	 * @returns {string}
	 */
	TableInstance.prototype.exportProfiles = function() {
		return JSON.stringify(this._columnProfiles ? this._columnProfiles.profiles : []);
	};

	/**
	 * Import profiles from JSON
	 * @param {string} json - JSON string
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.importProfiles = function(json) {
		try {
			var profiles = JSON.parse(json);
			var self = this;
			profiles.forEach(function(p) {
				self._addProfile(p, false);
			});
			this._rebuildProfileMenu();
		} catch (e) {
			logError('[Tabla] Failed to import profiles:', e);
		}
		return this;
	};

	/**
	 * Toggle column visibility
	 * @param {string} colData - Column data key
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.toggleColumn = function(colData) {
		var isVisible = this._isColumnVisible(colData);
		this._setColumnVisible(colData, !isVisible);
		this._render();
		this._emit('columnToggle', { column: colData, visible: !isVisible });
		return this;
	};

	/**
	 * Show a column
	 * @param {string} colData - Column data key
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.showColumn = function(colData) {
		this._setColumnVisible(colData, true);
		this._render();
		this._emit('columnToggle', { column: colData, visible: true });
		return this;
	};

	/**
	 * Hide a column
	 * @param {string} colData - Column data key
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.hideColumn = function(colData) {
		this._setColumnVisible(colData, false);
		this._render();
		this._emit('columnToggle', { column: colData, visible: false });
		return this;
	};

	/**
	 * Get visible columns
	 * @returns {Array}
	 */
	TableInstance.prototype.getVisibleColumns = function() {
		var self = this;
		return this.config.columns
			.filter(function(col) { return self._isColumnVisible(col.data); })
			.map(function(col) { return col.data; });
	};

	/**
	 * Set visible columns
	 * @param {Array} columns - Array of column data keys
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.setVisibleColumns = function(columns) {
		var self = this;
		this.config.columns.forEach(function(col) {
			var visible = columns.indexOf(col.data) !== -1;
			self._setColumnVisible(col.data, visible);
		});
		this._render();
		if (this._columnProfiles) {
			this._rebuildProfileMenu();
		}
		return this;
	};

	// =========================================================================
	// Public API - Aggregation Methods
	// =========================================================================

	/**
	 * Get calculated aggregations
	 * @returns {Object}
	 */
	TableInstance.prototype.getAggregations = function() {
		return this._aggregations ? this._aggregations.calculated : {};
	};

	/**
	 * Get specific aggregation value
	 * @param {string} column - Column data key
	 * @param {string} [type] - Aggregation type (for columns with multiple)
	 * @returns {*}
	 */
	TableInstance.prototype.getAggregation = function(column, type) {
		var aggs = this.getAggregations();
		var colAgg = aggs[column];

		if (!colAgg) return null;

		// If array, find by type
		if (Array.isArray(colAgg)) {
			var found = colAgg.find(function(a) { return a.type === type; });
			return found ? found.value : null;
		}

		return colAgg.value;
	};

	/**
	 * Recalculate aggregations
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.recalculateAggregations = function() {
		if (this._aggregations) {
			this._calculateAggregations();
		}
		return this;
	};

	/**
	 * Add aggregation to column
	 * @param {string} column - Column data key
	 * @param {Object} config - Aggregation config { type, format, label }
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.addAggregation = function(column, config) {
		if (!this._aggregations) {
			this.config.aggregations = this.config.aggregations || { enabled: true, columns: {} };
			this._initAggregations();
		}

		if (!this._aggregations.config.columns) {
			this._aggregations.config.columns = {};
		}

		var existing = this._aggregations.config.columns[column];

		if (existing && !Array.isArray(existing)) {
			// Convert to array
			this._aggregations.config.columns[column] = [existing, config];
		} else if (Array.isArray(existing)) {
			existing.push(config);
		} else {
			this._aggregations.config.columns[column] = config;
		}

		this._calculateAggregations();
		return this;
	};

	/**
	 * Remove aggregation from column
	 * @param {string} column - Column data key
	 * @param {string} [type] - Aggregation type to remove (optional, removes all if not specified)
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.removeAggregation = function(column, type) {
		if (!this._aggregations) return this;

		var existing = this._aggregations.config.columns[column];

		if (type && Array.isArray(existing)) {
			this._aggregations.config.columns[column] = existing.filter(function(a) {
				return a.type !== type;
			});

			if (this._aggregations.config.columns[column].length === 0) {
				delete this._aggregations.config.columns[column];
			}
		} else {
			delete this._aggregations.config.columns[column];
		}

		delete this._aggregations.calculated[column];
		this._calculateAggregations();
		return this;
	};

	/**
	 * Show/hide aggregation footer/header
	 * @param {boolean} show - Whether to show
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.showAggregations = function(show) {
		if (this._aggregationFooter) {
			this._aggregationFooter.style.display = show ? '' : 'none';
		}
		if (this._aggregationHeader) {
			this._aggregationHeader.style.display = show ? '' : 'none';
		}
		return this;
	};

	/**
	 * Export aggregations as simple object
	 * @returns {Object}
	 */
	TableInstance.prototype.exportAggregations = function() {
		var result = {};
		var aggs = this.getAggregations();

		Object.keys(aggs).forEach(function(column) {
			var colAgg = aggs[column];

			if (Array.isArray(colAgg)) {
				result[column] = {};
				colAgg.forEach(function(a) {
					result[column][a.type] = a.value;
				});
			} else {
				result[column] = colAgg.value;
			}
		});

		return result;
	};

	// =========================================================================
	// Public API - LiveBinding Methods
	// =========================================================================

	/**
	 * Check if live binding is connected
	 * @returns {boolean}
	 */
	TableInstance.prototype.isLiveConnected = function() {
		return this._liveBinding ? this._liveBinding.connected : false;
	};

	/**
	 * Pause live binding
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.pauseLiveBinding = function() {
		if (!this._liveBinding) return this;

		this._liveBinding.paused = true;

		if (this._liveBinding.pollInterval) {
			clearInterval(this._liveBinding.pollInterval);
			this._liveBinding.pollInterval = null;
		}

		// Unsubscribe from shared WebSocket channels (don't close the shared connection)
		if (this._liveBinding.wsUnsubscribes) {
			this._liveBinding.wsUnsubscribes.forEach(function(unsubscribe) {
				if (typeof unsubscribe === 'function') {
					unsubscribe();
				}
			});
			this._liveBinding.wsUnsubscribes = [];
		}

		// Remove status handler
		if (this._liveBinding.wsStatusHandler && adapters.socket) {
			adapters.socket.off('status_changed', this._liveBinding.wsStatusHandler);
			this._liveBinding.wsStatusHandler = null;
		}

		// The table's own socket closes; resume opens it again
		if (this._liveBinding.closeSocket) {
			this._liveBinding.closeSocket();
			this._setLiveConnected(false);
		}

		if (this._liveBinding.eventSource) {
			this._liveBinding.eventSource.close();
		}

		this._emit('livePaused', {});

		return this;
	};

	/**
	 * Resume live binding
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.resumeLiveBinding = function() {
		if (!this._liveBinding || !this._liveBinding.paused) return this;

		this._liveBinding.paused = false;
		this._liveBinding.destroyed = false;

		var config = this.config.liveBinding;

		// Reinitialize based on source
		switch (this._liveBinding.source) {
			case 'ajax':
				this._initAjaxLiveBinding(config.ajax || {});
				break;
			case 'websocket':
				if (this._liveBinding.reconnect) {
					this._liveBinding.reconnect();
				} else {
					this._initWebSocketBinding(config.websocket || {});
				}
				break;
			case 'eventsource':
				this._initEventSourceBinding(config.eventsource || {});
				break;
		}

		this._emit('liveResumed', {});

		return this;
	};

	/**
	 * Force immediate refresh
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.refreshLive = function() {
		if (!this._liveBinding) return this;

		if (this._liveBinding.fetchData) {
			this._liveBinding.fetchData();
		} else {
			this._loadData();
		}

		return this;
	};

	/**
	 * Push update (for custom source)
	 * @param {Object|Array} data - Row data or array of rows
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.pushUpdate = function(data) {
		if (Array.isArray(data)) {
			this._handleLiveUpdate(data);
		} else {
			this._handleRowUpdate(data);
		}
		return this;
	};

	/**
	 * Push delete (for custom source)
	 * @param {string|number} id - Row ID to delete
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.pushDelete = function(id) {
		this._handleRowDelete(id);
		return this;
	};

	/**
	 * Destroy live binding
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.destroyLiveBinding = function() {
		if (!this._liveBinding) return this;

		this._liveBinding.destroyed = true;
		this._liveBinding.paused = true;

		if (this._liveBinding.pollInterval) {
			clearInterval(this._liveBinding.pollInterval);
		}

		if (this._liveBinding.heartbeatInterval) {
			clearInterval(this._liveBinding.heartbeatInterval);
		}

		// Unsubscribe from shared WebSocket channels
		if (this._liveBinding.wsUnsubscribes) {
			this._liveBinding.wsUnsubscribes.forEach(function(unsubscribe) {
				if (typeof unsubscribe === 'function') {
					unsubscribe();
				}
			});
		}

		// Remove status handler
		if (this._liveBinding.wsStatusHandler && adapters.socket) {
			adapters.socket.off('status_changed', this._liveBinding.wsStatusHandler);
		}

		if (this._liveBinding.closeSocket) {
			this._liveBinding.closeSocket();
		}

		if (this._liveBinding.eventSource) {
			this._liveBinding.eventSource.close();
		}

		// Remove indicator
		var indicator = this.container.querySelector('.tabla-live-indicator');
		if (indicator && indicator.parentNode) {
			indicator.parentNode.removeChild(indicator);
		}

		this._liveBinding = null;

		this._emit('liveDestroyed', {});

		return this;
	};

	/**
	 * Get live binding status
	 * @returns {Object}
	 */
	TableInstance.prototype.getLiveStatus = function() {
		if (!this._liveBinding) {
			return { enabled: false };
		}

		return {
			enabled: true,
			connected: this._liveBinding.connected,
			paused: this._liveBinding.paused,
			source: this._liveBinding.source,
			lastUpdate: this._liveBinding.lastUpdate
		};
	};

	// =========================================================================
	// Public API - Export & Buttons Methods
	// =========================================================================

	/**
	 * Export current data
	 * @param {string} format - 'csv', 'xlsx', or 'json'
	 * @param {Object} options - Export options
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.export = function(format, options) {
		var config = {
			format: format || 'csv',
			filename: this.config.tableName || 'export'
		};

		if (options) {
			for (var key in options) {
				if (options.hasOwnProperty(key)) {
					config[key] = options[key];
				}
			}
		}

		this._handleExport(config);
		return this;
	};

	/**
	 * Add custom button
	 * @param {Object} config - Button configuration
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.addButton = function(config) {
		if (!this._buttonContainer) {
			this._buttonContainer = this._createButtonContainer();
			this._buttons = [];
		}

		this._createButton(config, this._buttonContainer);
		return this;
	};

	/**
	 * Remove button by text
	 * @param {string} text - Button text
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.removeButton = function(text) {
		if (!this._buttons) return this;

		var self = this;
		this._buttons = this._buttons.filter(function(btn) {
			if (btn.config.text === text) {
				if (btn.element.parentNode) {
					btn.element.parentNode.removeChild(btn.element);
				}
				return false;
			}
			return true;
		});

		return this;
	};

	/**
	 * Set column visibility
	 * @param {number} columnIndex - Column index
	 * @param {boolean} visible - Visibility state
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.setColumnVisibility = function(columnIndex, visible) {
		this._toggleColumnVisibility(columnIndex, visible);
		return this;
	};

	/**
	 * Get visible columns
	 * @returns {Array}
	 */
	TableInstance.prototype.getVisibleColumns = function() {
		return this.config.columns.filter(function(col) {
			return col.visible !== false;
		});
	};

	/**
	 * Get button by text
	 * @param {string} text - Button text
	 * @returns {Object|null}
	 */
	TableInstance.prototype.getButton = function(text) {
		if (!this._buttons) return null;

		for (var i = 0; i < this._buttons.length; i++) {
			if (this._buttons[i].config.text === text) {
				return this._buttons[i];
			}
		}

		return null;
	};

	/**
	 * Enable/disable button by text
	 * @param {string} text - Button text
	 * @param {boolean} enabled - Enabled state
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.setButtonEnabled = function(text, enabled) {
		var btn = this.getButton(text);
		if (btn) {
			btn.element.disabled = !enabled;
			D.one(btn.element).classToggle('disabled', !enabled);
		}
		return this;
	};

	// =========================================================================
	// Public API - Data Methods
	// =========================================================================

	/**
	 * Set table data (Bindable Interface)
	 */
	TableInstance.prototype.setData = function(data) {
		var rows = Array.isArray(data) ? data : (data && data.data) || [];
		this._setClientData(rows);
		return this;
	};

	/**
	 * Get table data (Bindable Interface)
	 */
	TableInstance.prototype.getData = function() {
		return this.data.slice();
	};

	/**
	 * Add rows (Bindable Interface)
	 */
	TableInstance.prototype.addData = function(data) {
		var self = this;
		var rows = Array.isArray(data) ? data : [data];
		var config = this._getAnimationConfig();

		if (config.enabled && rows.length <= 5) {
			// Use animated insert for small batches
			rows.forEach(function(row) {
				self.insertRowAnimated(row, { position: 'top', highlight: true });
			});
		} else {
			// Bulk add without animation
			this.data = rows.concat(this.data);
			this.totalRecords = this.data.length;
			this._applyClientFilters();
			this._renderData();
		}
		return this;
	};

	/**
	 * Remove rows by ID (Bindable Interface)
	 */
	TableInstance.prototype.removeData = function(ids) {
		var self = this;
		var idArray = Array.isArray(ids) ? ids : [ids];
		var config = this._getAnimationConfig();

		if (config.enabled && idArray.length <= 5) {
			// Use animated removal for small batches
			this.removeRowsAnimated(idArray);
		} else {
			// Bulk remove without animation
			var idsSet = {};
			idArray.forEach(function(id) { idsSet[String(id)] = true; });

			this.data = this.data.filter(function(row) {
				return !idsSet[String(self._rowKey(row))];
			});

			this.totalRecords = this.data.length;
			this._applyClientFilters();
			this._renderData();
		}
		return this;
	};

	/**
	 * Update row by ID (Bindable Interface)
	 * @param {string|number} id - Row ID
	 * @param {Object} updates - Update data
	 * @returns {TableInstance}
	 */
	TableInstance.prototype.updateData = function(id, updates) {
		var idField = this.config.idField || 'id';
		var index = this._findDataIndexById(id);

		if (index !== -1) {
			var rowData = {};
			for (var key in this.data[index]) {
				if (this.data[index].hasOwnProperty(key)) {
					rowData[key] = this.data[index][key];
				}
			}
			for (var uKey in updates) {
				if (updates.hasOwnProperty(uKey)) {
					rowData[uKey] = updates[uKey];
				}
			}
			rowData[idField] = id; // Ensure ID preserved
			this.updateRowAnimated(rowData);
		}

		return this;
	};

	/**
	 * Clear all data (Bindable Interface)
	 */
	TableInstance.prototype.clearData = function() {
		this.data = [];
		this.displayData = [];
		this.totalRecords = 0;
		this.filteredRecords = 0;
		this._renderData();
		return this;
	};

	/**
	 * Reload data from server
	 */
	TableInstance.prototype.reload = function(resetPaging) {
		if (resetPaging) {
			this.currentPage = 1;
		}
		this._loadData();
		return this;
	};

	/**
	 * Get or set search value
	 * @param {string} [query] - Search query
	 * @returns {string|this}
	 */
	TableInstance.prototype.search = function(query) {
		// Getter
		if (query === undefined) {
			return this.searchQuery || '';
		}

		// Setter - update input if exists
		if (this.searchInput && this.searchInput.el) {
			this.searchInput.el.value = query;
		}

		this._handleSearchInput(query);
		return this;
	};

	/**
	 * Clear search
	 * @returns {this}
	 */
	TableInstance.prototype.clearSearch = function() {
		return this.search('');
	};

	/**
	 * Draw/refresh the table
	 */
	TableInstance.prototype.draw = function(resetPaging) {
		if (resetPaging === true || resetPaging === 'full-reset') {
			this.currentPage = 1;
		}
		this._loadData();
		return this;
	};

	/**
	 * Recalculate responsive layout
	 * Call this after showing a hidden table or changing container dimensions
	 * @returns {this}
	 */
	TableInstance.prototype.recalculate = function() {
		this._determineBreakpoint(true);
		return this;
	};

	/**
	 * Get or set current page
	 * @param {number} [pageNum] - Page number (1-based)
	 * @returns {Object|this} Page info object or this for chaining
	 */
	TableInstance.prototype.page = function(pageNum) {
		// Getter
		if (pageNum === undefined) {
			var length = this.config.pageLength;
			var shown = (this._lastPageData || []).length;
			var all = !this.config.paging || length <= 0 || this._pagingType === 'loadmore';
			var start = all ? 0 : (this.currentPage - 1) * length;
			return {
				page: this.currentPage,
				pages: this._totalKnown ? this._getTotalPages() : null,
				start: start,
				end: all || !this._totalKnown ? start + shown : Math.min(this.currentPage * length, this.filteredRecords),
				length: length,
				recordsTotal: this.totalRecords,
				recordsFiltered: this.filteredRecords
			};
		}

		// Setter. Cursor paging moves one page at a time; Load more adds pages
		if (this._pagingType === 'cursor' && this.pager) {
			if (pageNum === 'next') { this.pager.next(); }
			else if (pageNum === 'prev' || pageNum === 'previous') { this.pager.prev(); }
			else if (pageNum === 'first' || pageNum === 1) { this.pager.first(); }
			else { logWarn('[Tabla] page(' + pageNum + '): cursor paging goes first, next or previous'); }
			return this;
		}
		if (this._pagingType === 'loadmore' && pageNum === 'next') {
			return this.loadMore();
		}
		this._goToPage(pageNum);
		return this;
	};

	/**
	 * Get or set page length
	 * @param {number} [length] - New page length
	 * @returns {number|this} Current page length or this for chaining
	 */
	TableInstance.prototype.pageLength = function(length) {
		if (length === undefined) {
			return this.config.pageLength;
		}

		length = parseInt(length, 10);
		if (isNaN(length) || length === 0 || length < -1) return this;

		// Update select if exists
		var select = this.wrapper.el.querySelector('.tabla-length-select');
		if (select) {
			select.value = length;
			// The combo box over it follows
			var combo = adapters.comboBox && adapters.comboBox.getInstance ? adapters.comboBox.getInstance(select) : null;
			if (combo) {
				combo.setValue(length);
			}
		}

		this._setPageLength(length);
		return this;
	};

	// =========================================================================
	// Public API
	// =========================================================================

	/**
	 * Destroy the table instance
	 */
	TableInstance.prototype.destroy = function() {
		this._unbindEvents();

		// Clear keyboard handlers
		if (this._keyboardUnregisters && this._keyboardUnregisters.length) {
			this._keyboardUnregisters.forEach(function(unregister) {
				if (typeof unregister === 'function') {
					unregister();
				}
			});
			this._keyboardUnregisters = [];
		}

		// Clear timeouts
		if (this.searchTimeout) {
			clearTimeout(this.searchTimeout);
		}

		// A request in flight: cancelled (its response is ignored anyway, see _loadData)
		if (this._abort) {
			try { this._abort.abort(); } catch (e) { /* already settled */ }
			this._abort = null;
		}

		// The pager
		if (this.pager) {
			this.pager.destroy();
			this.pager = null;
		}

		// Cleanup visibility observer
		if (this._visibilityObserver) {
			this._visibilityObserver.disconnect();
			this._visibilityObserver = null;
		}

		// Cleanup live binding (WebSocket, SSE, polling)
		this.destroyLiveBinding();

		// Cleanup accessibility
		this._destroyAccessibility();

		// Stop listening for the named row events
		this._destroyWebSocket();

		// Remove from registry
		var containerId = this.container.id || this.id;
		_instances.unregister(containerId);

		// Remove DOM
		if (this.wrapper && this.wrapper.el && this.wrapper.el.parentNode) {
			this.wrapper.el.parentNode.removeChild(this.wrapper.el);
		}

		this.isDestroyed = true;

		// Emit event
		if (Bus) {
			Bus.emit('tabla:destroy', { id: this.id });
		}

		if (this.config.debug) {
			console.log('[Tabla] Destroyed:', this.id);
		}
	};

	// =========================================================================
	// Static Methods
	// =========================================================================

	/**
	 * Initialize a table
	 * @param {string|HTMLElement} selector - Selector or element
	 * @param {Object} options - Configuration
	 * @returns {TableInstance}
	 */
	Table.init = function(selector, options) {
		var element = typeof selector === 'string'
			? document.querySelector(selector)
			: selector;

		if (!element) {
			logError('[Tabla] Element not found:', selector);
			return null;
		}

		// Check for existing instance by element
		var existingInstance = _instances.getByElement(element);
		if (existingInstance) {
			return existingInstance;
		}

		var instance = new TableInstance(element, options);
		return instance;
	};

	/**
	 * Get instance by ID or element
	 * @param {string|HTMLElement} idOrElement
	 * @returns {TableInstance|null}
	 */
	Table.getInstance = function(idOrElement) {
		if (typeof idOrElement === 'string') {
			// Try as ID first
			var byId = _instances.get(idOrElement);
			if (byId) return byId;
			// Try as selector
			var element = document.querySelector(idOrElement);
			return element ? _instances.getByElement(element) : null;
		}
		return idOrElement ? _instances.getByElement(idOrElement) : null;
	};

	/**
	 * Destroy a table instance
	 * @param {string|HTMLElement} idOrElement
	 */
	Table.destroy = function(idOrElement) {
		var instance = Table.getInstance(idOrElement);
		if (instance) {
			instance.destroy();
		}
	};

	/**
	 * Destroy all table instances
	 */
	Table.destroyAll = function() {
		_instances.destroyAll();
	};

	/**
	 * Get all instances as a Map
	 * @returns {Map}
	 */
	Table.getAll = function() {
		return _instances.getMap();
	};

	/**
	 * Instances registry (Map-like interface)
	 * Returns a live Map of current instances
	 * @type {Map}
	 */
	Object.defineProperty(Table, 'instances', {
		get: function() {
			return _instances.getMap ? _instances.getMap() : new Map();
		},
		enumerable: true,
		configurable: true
	});


	// =========================================================================
	// Public API
	// =========================================================================

	Table.version = VERSION;
	Table.defaults = DEFAULTS;
	Table.columnDefaults = COLUMN_DEFAULTS;
	Table.settings = settings;

	Table.on = Bus.on;
	Table.once = Bus.once;
	Table.off = Bus.off;
	Table.emit = Bus.emit;

	Table.text = translate;
	Table.locale = setLocale;
	Table.addLocale = addLocale;
	Table.locales = localeCatalog;
	Table.onLocaleChange = onLocaleChange;

	Table.use = useAdapter;
	Table.adapters = adapters;

	Table.renderers = Renderers;
	Table.icons = ICON_PATHS;
	Table.icon = iconHtml;
	Table.wireDropdown = wireDropdown;
	Table.escapeHtml = escapeHtml;

	Table.Pagination = Pager;
	Table.ContextMenu = ContextMenu;
	Table.Fuzzy = Fuzzy;
	Table.Announce = Announce;
	Table.Dom = D;

	window.Tabla = Table;

})(window, document);
