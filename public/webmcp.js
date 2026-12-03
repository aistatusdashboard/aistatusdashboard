/* WebMCP tools for aistatusdashboard.com.
 *
 * WebMCP (W3C Web Machine Learning CG draft) lets a page register tools that an
 * agent inside the browser can call. These three mirror tools of the MCP server
 * this site ran until the consumer rebuild (b3da02f) - same names, same meaning -
 * and read only this site's own public, same-origin data:
 *   status.get_summary  <- /status.json, /api/public/v1/casual/status
 *   incidents.search    <- /rss.xml (the 25 most recent incidents)
 *   incidents.get       <- the incident page's own schema.org data
 * The other four old tools (status.get_health_matrix, metrics.query,
 * recommendations.get_fallback_plan, policy.generate) have no endpoint on the
 * site any more, so they are not registered.
 *
 * Loaded on every page as /webmcp.js?v=<content hash> (see next.config.js and
 * app/layout.tsx). It must never break a page: without WebMCP it does nothing.
 */
(function () {
  'use strict';
  try {
    var mc = document.modelContext || navigator.modelContext; // navigator.*: older trial builds
    if (!mc || typeof mc.registerTool !== 'function') return;

    var MAX = 1500; // Chrome's budget for a tool result
    function clip(text) {
      text = String(text);
      return text.length <= MAX ? text : text.slice(0, MAX - 15) + ' ...[truncated]';
    }
    function args(input) {
      // Older Chrome hands execute() a JSON string.
      if (typeof input === 'string') {
        try { input = JSON.parse(input); } catch (e) { input = {}; }
      }
      return input && typeof input === 'object' ? input : {};
    }
    function norm(value) {
      return String(value == null ? '' : value).toLowerCase().replace(/[^a-z0-9]+/g, '');
    }
    function getJson(url) {
      return fetch(url, { credentials: 'omit' }).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      });
    }
    function getText(url) {
      return fetch(url, { credentials: 'omit' }).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.text();
      });
    }
    var WORD = { up: 'up', degraded: 'having issues', down: 'down', unknown: 'unknown (status page unreadable)' };

    function statusSummary(input) {
      var want = norm(args(input).provider);
      return getJson('/status.json').then(function (board) {
        var apps = board.apps || [];
        if (!want) {
          var bad = apps.filter(function (a) { return a.status === 'down' || a.status === 'degraded'; });
          var unknown = apps.filter(function (a) { return a.status === 'unknown'; });
          var lines = ['AI Status: ' + apps.length + ' AI apps, official status pages read every 5 minutes. Checked ' + board.generated_at + '.'];
          lines.push(bad.length
            ? 'Not fully working (' + bad.length + '): ' + bad.map(function (a) { return a.app + ' = ' + WORD[a.status]; }).join('; ') + '.'
            : 'No app is reported down or having issues.');
          if (unknown.length) lines.push('Unknown (' + unknown.length + '): ' + unknown.map(function (a) { return a.app; }).join(', ') + '.');
          lines.push((bad.length || unknown.length ? 'All other apps are up. ' : '') + 'Pass "provider" (e.g. chatgpt, claude, openai) for one app.');
          return clip(lines.join('\n'));
        }
        var hits = apps.filter(function (a) { return norm(a.id) === want || norm(a.app) === want; });
        if (!hits.length) hits = apps.filter(function (a) { return norm(a.provider) === want; });
        if (!hits.length) hits = apps.filter(function (a) { return norm(a.id).indexOf(want) >= 0 || norm(a.app).indexOf(want) >= 0; });
        if (!hits.length) return clip('No app or provider matches "' + args(input).provider + '". Known ids: ' + apps.map(function (a) { return a.id; }).join(', '));
        if (hits.length > 1) {
          return clip(hits.map(function (a) {
            return a.app + ' (' + a.provider + '): ' + WORD[a.status] + '. ' + (a.summary || '') + ' ' + a.page;
          }).join('\n'));
        }
        var app = hits[0];
        return getJson('/api/public/v1/casual/status?app=' + encodeURIComponent(app.id)).then(function (res) {
          var d = res.data || {};
          var out = [app.app + ' (' + app.provider + '): ' + WORD[app.status] + '. ' + (d.headline || app.summary || '')];
          var official = d.official_page || {};
          if (official.url) out.push('Official status page ' + official.url + ' reads "' + (official.status || 'unknown') + '" as of ' + (official.read_at || 'unknown') + '.');
          (d.official_notices || []).slice(0, 3).forEach(function (n) {
            out.push('Official notice: ' + (n.title || n.name || '') + (n.status ? ' [' + n.status + ']' : ''));
          });
          if (d.symptoms && d.symptoms.length) out.push('Symptoms: ' + d.symptoms.join('; '));
          out.push('Page: ' + app.page);
          return clip(out.join('\n'));
        }).catch(function () {
          return clip(app.app + ' (' + app.provider + '): ' + WORD[app.status] + '. ' + (app.summary || '') + ' ' + app.page);
        });
      }).catch(function (error) {
        return 'Could not read the status board: ' + (error && error.message ? error.message : error);
      });
    }

    function incidentId(link) {
      var m = /\/incidents\/([^/?#]+)/.exec(link || '');
      if (!m) return '';
      try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; }
    }

    function searchIncidents(input) {
      var a = args(input);
      var want = norm(a.provider);
      var q = String(a.q || '').toLowerCase().trim();
      var since = a.since ? Date.parse(a.since) : NaN;
      var limit = Math.min(Math.max(parseInt(a.limit, 10) || 8, 1), 25);
      return getText('/rss.xml').then(function (xml) {
        var doc = new DOMParser().parseFromString(xml, 'application/xml');
        var items = Array.prototype.slice.call(doc.getElementsByTagName('item')).map(function (item) {
          function field(name) { var el = item.getElementsByTagName(name)[0]; return el ? el.textContent || '' : ''; }
          var title = field('title');
          var id = incidentId(field('link'));
          return {
            id: id,
            title: title.replace(/\s*\((ongoing|resolved)\)\s*$/i, ''),
            ongoing: /\(ongoing\)\s*$/i.test(title),
            app: field('category'),
            when: field('pubDate'),
            text: field('description'),
          };
        });
        var total = items.length;
        items = items.filter(function (i) {
          if (want && norm(i.app).indexOf(want) < 0 && norm(i.id.split(':')[0]) !== want) return false;
          if (a.active_only && !i.ongoing) return false;
          if (q && (i.title + ' ' + i.text + ' ' + i.app).toLowerCase().indexOf(q) < 0) return false;
          if (!isNaN(since) && Date.parse(i.when) < since) return false;
          return true;
        });
        if (!items.length) return 'No matching incident among the ' + total + ' most recent. Full history: https://aistatusdashboard.com/incidents';
        var lines = [items.length + ' of the ' + total + ' most recent incidents match:'];
        items.slice(0, limit).forEach(function (i) {
          var when = new Date(i.when);
          lines.push('- [' + (i.ongoing ? 'ongoing' : 'resolved') + '] ' + i.title + ' | ' + (isNaN(when) ? i.when : when.toISOString().slice(0, 16) + 'Z') + ' | id ' + i.id);
        });
        lines.push('Use incidents.get with an id for details.');
        return clip(lines.join('\n'));
      }).catch(function (error) {
        return 'Could not read the incident feed: ' + (error && error.message ? error.message : error);
      });
    }

    function getIncident(input) {
      var id = String(args(input).incident_id || '').trim();
      var fromUrl = incidentId(id);
      if (fromUrl) id = fromUrl;
      if (!/^[a-z0-9-]+:[A-Za-z0-9_-]+$/.test(id)) {
        return Promise.resolve('incident_id must look like "provider:id" (for example openai:01M5GPE9C4E19HE461P8JAMYXD). Find ids with incidents.search.');
      }
      var page = '/incidents/' + encodeURIComponent(id);
      return fetch(page, { credentials: 'omit' }).then(function (res) {
        if (res.status === 404) return 'No incident with id ' + id + '.';
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.text().then(function (html) {
          var doc = new DOMParser().parseFromString(html, 'text/html');
          var event = null;
          Array.prototype.forEach.call(doc.querySelectorAll('script[type="application/ld+json"]'), function (node) {
            try {
              var data = JSON.parse(node.textContent || 'null');
              (Array.isArray(data) ? data : [data]).forEach(function (d) { if (d && d['@type'] === 'Event') event = d; });
            } catch (e) { /* not ours */ }
          });
          if (!event) return 'No incident with id ' + id + '.';
          var out = [event.name || id];
          out.push('Status: ' + (/EventCompleted/.test(event.eventStatus || '') ? 'resolved' : 'ongoing'));
          if (event.startDate) out.push('Started: ' + event.startDate);
          if (event.endDate) out.push('Ended: ' + event.endDate);
          if (event.description) out.push('Latest update from the provider: ' + event.description);
          if (event.isBasedOn) out.push('Provider\'s own report: ' + event.isBasedOn);
          out.push('Page: https://aistatusdashboard.com' + page);
          return clip(out.join('\n'));
        });
      }).catch(function (error) {
        return 'Could not read incident ' + id + ': ' + (error && error.message ? error.message : error);
      });
    }

    // Everything here only reads. Incident titles, updates and official notices
    // are text written by the providers, not by this site, so every tool is
    // marked as returning untrusted content.
    var READ_ONLY = { readOnlyHint: true, untrustedContentHint: true, consequentialHint: false };

    var TOOLS = [
      {
        name: 'status.get_summary',
        description:
          'Is an AI app down right now? Returns the current official status of ChatGPT, Claude, Gemini and about 40 other AI apps, read from each provider\'s own status page every 5 minutes. With no argument it lists every app that is down or having issues; with "provider" it returns that one app.',
        inputSchema: {
          type: 'object',
          properties: {
            provider: { type: 'string', description: 'Optional app or provider id or name, e.g. chatgpt, claude, claude-code, openai, gemini.' },
          },
          required: [],
        },
        annotations: READ_ONLY,
        execute: statusSummary,
      },
      {
        name: 'incidents.search',
        description:
          'Search the 25 most recent incidents reported on AI providers\' official status pages (ChatGPT, Claude, Gemini, Copilot and others). Filter by app or provider, text, ongoing only, or start date. Returns titles, times and incident ids.',
        inputSchema: {
          type: 'object',
          properties: {
            provider: { type: 'string', description: 'Optional app or provider, e.g. chatgpt, openai, claude, github.' },
            q: { type: 'string', description: 'Optional text to find in the incident title or latest update.' },
            active_only: { type: 'boolean', description: 'Only incidents that are still ongoing.' },
            since: { type: 'string', description: 'Optional ISO date; only incidents updated on or after it.' },
            limit: { type: 'number', description: 'How many to return, 1 to 25. Default 8.' },
          },
          required: [],
        },
        annotations: READ_ONLY,
        execute: searchIncidents,
      },
      {
        name: 'incidents.get',
        description:
          'Fetch one incident by its stable id (from incidents.search): title, whether it is resolved, start and end time, the provider\'s latest update and a link to the provider\'s own report.',
        inputSchema: {
          type: 'object',
          properties: {
            incident_id: { type: 'string', description: 'Incident id in the form provider:id, e.g. openai:01M5GPE9C4E19HE461P8JAMYXD.' },
          },
          required: ['incident_id'],
        },
        annotations: READ_ONLY,
        execute: getIncident,
      },
    ];

    TOOLS.forEach(function (tool) {
      try {
        Promise.resolve(mc.registerTool(tool)).catch(function () { /* a rejected tool must not affect the page */ });
      } catch (e) { /* same */ }
    });
  } catch (e) {
    /* WebMCP is optional; the page must work without it. */
  }
})();
