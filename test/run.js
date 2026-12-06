/**
 * The test page's own script: loads the files of manifest.js, runs them and writes
 * the outcome into the page.
 *
 *   test/index.html                 press Run
 *   test/index.html?autorun=1       runs on load
 *   ?files=table,pagination         only the files whose name holds one of these
 *   ?filter=sort                    only the tests whose name matches
 */
(function(window, document) {
	'use strict';

	var params = new URLSearchParams(window.location.search);
	var only = (params.get('files') || '').split(',').filter(Boolean);
	var filter = params.get('filter');

	var summary = document.getElementById('summary');
	var failures = document.getElementById('failures');
	var runButton = document.getElementById('run');
	var bar = document.getElementById('bar');

	var files = (window.TABLA_TESTS || []).filter(function(file) {
		return !only.length || only.some(function(part) { return file.indexOf(part) !== -1; });
	});

	function load(file) {
		return new Promise(function(resolve) {
			var script = document.createElement('script');
			script.src = file;
			script.onload = resolve;
			script.onerror = function() {
				window.TABLA_TEST_LOAD_ERRORS.push(file);
				resolve();
			};
			document.body.appendChild(script);
		});
	}

	function say(text, state) {
		summary.textContent = text;
		summary.setAttribute('data-state', state || '');
	}

	function show(results) {
		var text = results.passed + ' passed, ' + results.failed + ' failed, ' + results.skipped + ' skipped, ' +
			results.total + ' in all, ' + (Math.round(results.duration / 100) / 10) + ' s';
		if (window.TABLA_TEST_LOAD_ERRORS.length) {
			text += '. Not loaded: ' + window.TABLA_TEST_LOAD_ERRORS.join(', ');
		}
		say(text, results.failed || window.TABLA_TEST_LOAD_ERRORS.length ? 'failed' : 'passed');
		bar.style.width = '100%';

		failures.textContent = '';
		results.failures.forEach(function(failure) {
			var item = document.createElement('li');
			var name = document.createElement('strong');
			name.textContent = failure.suite + ' > ' + failure.test;
			var message = document.createElement('pre');
			message.textContent = failure.error;
			item.appendChild(name);
			item.appendChild(message);
			failures.appendChild(item);
		});
	}

	function run() {
		runButton.disabled = true;
		failures.textContent = '';
		bar.style.width = '15%';
		say('Running ' + window.TablaTest.getTestCount(filter ? new RegExp(filter, 'i') : null) + ' tests', 'running');

		var options = {};
		if (filter) {
			options.filter = new RegExp(filter, 'i');
		}

		return window.TablaTest.runAll(options).then(function() {
			show(window.TablaTest.getResults());
			runButton.disabled = false;
		}).catch(function(error) {
			say('The run stopped: ' + (error && error.message ? error.message : error), 'failed');
			runButton.disabled = false;
		});
	}

	window.TABLA_TEST_LOAD_ERRORS = [];
	window.TABLA_TEST_READY = false;

	say('Loading ' + files.length + ' files');

	files.reduce(function(chain, file) {
		return chain.then(function() { return load(file); });
	}, Promise.resolve()).then(function() {
		window.TABLA_TEST_READY = true;
		say(window.TablaTest.getTestCount() + ' tests in ' + files.length + ' files');
		runButton.disabled = false;
		runButton.addEventListener('click', run);
		if (params.get('autorun') === '1') {
			setTimeout(run, 50);
		}
	});

})(window, document);
