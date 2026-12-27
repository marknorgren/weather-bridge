// Generated from web/weather.ts by pnpm run generate. Do not edit.
/*! openapi-fetch
MIT License

Copyright (c) 2023 Drew Powers

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
"use strict";
(() => {
  // node_modules/openapi-fetch/dist/index.mjs
  var PATH_PARAM_RE = /\{[^{}]+\}/g;
  var supportsRequestInitExt = () => {
    return typeof process === "object" && Number.parseInt(process?.versions?.node?.substring(0, 2)) >= 18 && process.versions.undici;
  };
  function randomID() {
    return Math.random().toString(36).slice(2, 11);
  }
  function createClient(clientOptions) {
    let {
      baseUrl = "",
      Request: CustomRequest = globalThis.Request,
      fetch: baseFetch = globalThis.fetch,
      querySerializer: globalQuerySerializer,
      bodySerializer: globalBodySerializer,
      pathSerializer: globalPathSerializer,
      headers: baseHeaders,
      requestInitExt = void 0,
      ...baseOptions
    } = { ...clientOptions };
    requestInitExt = supportsRequestInitExt() ? requestInitExt : void 0;
    baseUrl = removeTrailingSlash(baseUrl);
    const globalMiddlewares = [];
    async function coreFetch(schemaPath, fetchOptions) {
      const {
        baseUrl: localBaseUrl,
        fetch: fetch2 = baseFetch,
        Request = CustomRequest,
        headers,
        params = {},
        parseAs = "json",
        querySerializer: requestQuerySerializer,
        bodySerializer = globalBodySerializer ?? defaultBodySerializer,
        pathSerializer: requestPathSerializer,
        body,
        middleware: requestMiddlewares = [],
        ...init
      } = fetchOptions || {};
      let finalBaseUrl = baseUrl;
      if (localBaseUrl) {
        finalBaseUrl = removeTrailingSlash(localBaseUrl) ?? baseUrl;
      }
      let querySerializer = typeof globalQuerySerializer === "function" ? globalQuerySerializer : createQuerySerializer(globalQuerySerializer);
      if (requestQuerySerializer) {
        querySerializer = typeof requestQuerySerializer === "function" ? requestQuerySerializer : createQuerySerializer({
          ...typeof globalQuerySerializer === "object" ? globalQuerySerializer : {},
          ...requestQuerySerializer
        });
      }
      const pathSerializer = requestPathSerializer || globalPathSerializer || defaultPathSerializer;
      const serializedBody = body === void 0 ? void 0 : bodySerializer(
        body,
        // Note: we declare mergeHeaders() both here and below because it’s a bit of a chicken-or-egg situation:
        // bodySerializer() needs all headers so we aren’t dropping ones set by the user, however,
        // the result of this ALSO sets the lowest-priority content-type header. So we re-merge below,
        // setting the content-type at the very beginning to be overwritten.
        // Lastly, based on the way headers work, it’s not a simple “present-or-not” check becauase null intentionally un-sets headers.
        mergeHeaders(baseHeaders, headers, params.header)
      );
      const finalHeaders = mergeHeaders(
        // with no body, we should not to set Content-Type
        serializedBody === void 0 || // if serialized body is FormData; browser will correctly set Content-Type & boundary expression
        serializedBody instanceof FormData ? {} : {
          "Content-Type": "application/json"
        },
        baseHeaders,
        headers,
        params.header
      );
      const finalMiddlewares = [...globalMiddlewares, ...requestMiddlewares];
      const requestInit = {
        redirect: "follow",
        ...baseOptions,
        ...init,
        body: serializedBody,
        headers: finalHeaders
      };
      let id;
      let options;
      let request = new Request(
        createFinalURL(schemaPath, { baseUrl: finalBaseUrl, params, querySerializer, pathSerializer }),
        requestInit
      );
      let response;
      for (const key in init) {
        if (!(key in request)) {
          request[key] = init[key];
        }
      }
      if (finalMiddlewares.length) {
        id = randomID();
        options = Object.freeze({
          baseUrl: finalBaseUrl,
          fetch: fetch2,
          parseAs,
          querySerializer,
          bodySerializer,
          pathSerializer
        });
        for (const m of finalMiddlewares) {
          if (m && typeof m === "object" && typeof m.onRequest === "function") {
            const result = await m.onRequest({
              request,
              schemaPath,
              params,
              options,
              id
            });
            if (result) {
              if (result instanceof Request) {
                request = result;
              } else if (result instanceof Response) {
                response = result;
                break;
              } else {
                throw new Error("onRequest: must return new Request() or Response() when modifying the request");
              }
            }
          }
        }
      }
      if (!response) {
        try {
          response = await fetch2(request, requestInitExt);
        } catch (error2) {
          let errorAfterMiddleware = error2;
          if (finalMiddlewares.length) {
            for (let i = finalMiddlewares.length - 1; i >= 0; i--) {
              const m = finalMiddlewares[i];
              if (m && typeof m === "object" && typeof m.onError === "function") {
                const result = await m.onError({
                  request,
                  error: errorAfterMiddleware,
                  schemaPath,
                  params,
                  options,
                  id
                });
                if (result) {
                  if (result instanceof Response) {
                    errorAfterMiddleware = void 0;
                    response = result;
                    break;
                  }
                  if (result instanceof Error) {
                    errorAfterMiddleware = result;
                    continue;
                  }
                  throw new Error("onError: must return new Response() or instance of Error");
                }
              }
            }
          }
          if (errorAfterMiddleware) {
            throw errorAfterMiddleware;
          }
        }
        if (finalMiddlewares.length) {
          for (let i = finalMiddlewares.length - 1; i >= 0; i--) {
            const m = finalMiddlewares[i];
            if (m && typeof m === "object" && typeof m.onResponse === "function") {
              const result = await m.onResponse({
                request,
                response,
                schemaPath,
                params,
                options,
                id
              });
              if (result) {
                if (!(result instanceof Response)) {
                  throw new Error("onResponse: must return new Response() when modifying the response");
                }
                response = result;
              }
            }
          }
        }
      }
      const contentLength = response.headers.get("Content-Length");
      if (response.status === 204 || request.method === "HEAD" || contentLength === "0" && !response.headers.get("Transfer-Encoding")?.includes("chunked")) {
        return response.ok ? { data: void 0, response } : { error: void 0, response };
      }
      if (response.ok) {
        const getResponseData = async () => {
          if (parseAs === "stream") {
            return response.body;
          }
          if (parseAs === "json" && !contentLength) {
            const raw = await response.text();
            return raw ? JSON.parse(raw) : void 0;
          }
          return await response[parseAs]();
        };
        return { data: await getResponseData(), response };
      }
      let error = await response.text();
      try {
        error = JSON.parse(error);
      } catch {
      }
      return { error, response };
    }
    return {
      request(method, url, init) {
        return coreFetch(url, { ...init, method: method.toUpperCase() });
      },
      /** Call a GET endpoint */
      GET(url, init) {
        return coreFetch(url, { ...init, method: "GET" });
      },
      /** Call a PUT endpoint */
      PUT(url, init) {
        return coreFetch(url, { ...init, method: "PUT" });
      },
      /** Call a POST endpoint */
      POST(url, init) {
        return coreFetch(url, { ...init, method: "POST" });
      },
      /** Call a DELETE endpoint */
      DELETE(url, init) {
        return coreFetch(url, { ...init, method: "DELETE" });
      },
      /** Call a OPTIONS endpoint */
      OPTIONS(url, init) {
        return coreFetch(url, { ...init, method: "OPTIONS" });
      },
      /** Call a HEAD endpoint */
      HEAD(url, init) {
        return coreFetch(url, { ...init, method: "HEAD" });
      },
      /** Call a PATCH endpoint */
      PATCH(url, init) {
        return coreFetch(url, { ...init, method: "PATCH" });
      },
      /** Call a TRACE endpoint */
      TRACE(url, init) {
        return coreFetch(url, { ...init, method: "TRACE" });
      },
      /** Register middleware */
      use(...middleware) {
        for (const m of middleware) {
          if (!m) {
            continue;
          }
          if (typeof m !== "object" || !("onRequest" in m || "onResponse" in m || "onError" in m)) {
            throw new Error("Middleware must be an object with one of `onRequest()`, `onResponse() or `onError()`");
          }
          globalMiddlewares.push(m);
        }
      },
      /** Unregister middleware */
      eject(...middleware) {
        for (const m of middleware) {
          const i = globalMiddlewares.indexOf(m);
          if (i !== -1) {
            globalMiddlewares.splice(i, 1);
          }
        }
      }
    };
  }
  function serializePrimitiveParam(name, value, options) {
    if (value === void 0 || value === null) {
      return "";
    }
    if (typeof value === "object") {
      throw new Error(
        "Deeply-nested arrays/objects aren\u2019t supported. Provide your own `querySerializer()` to handle these."
      );
    }
    return `${name}=${options?.allowReserved === true ? value : encodeURIComponent(value)}`;
  }
  function serializeObjectParam(name, value, options) {
    if (!value || typeof value !== "object") {
      return "";
    }
    const values = [];
    const joiner = {
      simple: ",",
      label: ".",
      matrix: ";"
    }[options.style] || "&";
    if (options.style !== "deepObject" && options.explode === false) {
      for (const k in value) {
        values.push(k, options.allowReserved === true ? value[k] : encodeURIComponent(value[k]));
      }
      const final2 = values.join(",");
      switch (options.style) {
        case "form": {
          return `${name}=${final2}`;
        }
        case "label": {
          return `.${final2}`;
        }
        case "matrix": {
          return `;${name}=${final2}`;
        }
        default: {
          return final2;
        }
      }
    }
    for (const k in value) {
      const finalName = options.style === "deepObject" ? `${name}[${k}]` : k;
      values.push(serializePrimitiveParam(finalName, value[k], options));
    }
    const final = values.join(joiner);
    return options.style === "label" || options.style === "matrix" ? `${joiner}${final}` : final;
  }
  function serializeArrayParam(name, value, options) {
    if (!Array.isArray(value)) {
      return "";
    }
    if (options.explode === false) {
      const joiner2 = { form: ",", spaceDelimited: "%20", pipeDelimited: "|" }[options.style] || ",";
      const final = (options.allowReserved === true ? value : value.map((v) => encodeURIComponent(v))).join(joiner2);
      switch (options.style) {
        case "simple": {
          return final;
        }
        case "label": {
          return `.${final}`;
        }
        case "matrix": {
          return `;${name}=${final}`;
        }
        // case "spaceDelimited":
        // case "pipeDelimited":
        default: {
          return `${name}=${final}`;
        }
      }
    }
    const joiner = { simple: ",", label: ".", matrix: ";" }[options.style] || "&";
    const values = [];
    for (const v of value) {
      if (options.style === "simple" || options.style === "label") {
        values.push(options.allowReserved === true ? v : encodeURIComponent(v));
      } else {
        values.push(serializePrimitiveParam(name, v, options));
      }
    }
    return options.style === "label" || options.style === "matrix" ? `${joiner}${values.join(joiner)}` : values.join(joiner);
  }
  function createQuerySerializer(options) {
    return function querySerializer(queryParams) {
      const search = [];
      if (queryParams && typeof queryParams === "object") {
        for (const name in queryParams) {
          const value = queryParams[name];
          if (value === void 0 || value === null) {
            continue;
          }
          if (Array.isArray(value)) {
            if (value.length === 0) {
              continue;
            }
            search.push(
              serializeArrayParam(name, value, {
                style: "form",
                explode: true,
                ...options?.array,
                allowReserved: options?.allowReserved || false
              })
            );
            continue;
          }
          if (typeof value === "object") {
            search.push(
              serializeObjectParam(name, value, {
                style: "deepObject",
                explode: true,
                ...options?.object,
                allowReserved: options?.allowReserved || false
              })
            );
            continue;
          }
          search.push(serializePrimitiveParam(name, value, options));
        }
      }
      return search.join("&");
    };
  }
  function defaultPathSerializer(pathname, pathParams) {
    let nextURL = pathname;
    for (const match of pathname.match(PATH_PARAM_RE) ?? []) {
      let name = match.substring(1, match.length - 1);
      let explode = false;
      let style = "simple";
      if (name.endsWith("*")) {
        explode = true;
        name = name.substring(0, name.length - 1);
      }
      if (name.startsWith(".")) {
        style = "label";
        name = name.substring(1);
      } else if (name.startsWith(";")) {
        style = "matrix";
        name = name.substring(1);
      }
      if (!pathParams || pathParams[name] === void 0 || pathParams[name] === null) {
        continue;
      }
      const value = pathParams[name];
      if (Array.isArray(value)) {
        nextURL = nextURL.replace(match, serializeArrayParam(name, value, { style, explode }));
        continue;
      }
      if (typeof value === "object") {
        nextURL = nextURL.replace(match, serializeObjectParam(name, value, { style, explode }));
        continue;
      }
      if (style === "matrix") {
        nextURL = nextURL.replace(match, `;${serializePrimitiveParam(name, value)}`);
        continue;
      }
      nextURL = nextURL.replace(match, style === "label" ? `.${encodeURIComponent(value)}` : encodeURIComponent(value));
    }
    return nextURL;
  }
  function defaultBodySerializer(body, headers) {
    if (body instanceof FormData) {
      return body;
    }
    if (headers) {
      const contentType = headers.get instanceof Function ? headers.get("Content-Type") ?? headers.get("content-type") : headers["Content-Type"] ?? headers["content-type"];
      if (contentType === "application/x-www-form-urlencoded") {
        return new URLSearchParams(body).toString();
      }
    }
    return JSON.stringify(body);
  }
  function createFinalURL(pathname, options) {
    let finalURL = `${options.baseUrl}${pathname}`;
    if (options.params?.path) {
      finalURL = options.pathSerializer(finalURL, options.params.path);
    }
    let search = options.querySerializer(options.params.query ?? {});
    if (search.startsWith("?")) {
      search = search.substring(1);
    }
    if (search) {
      finalURL += `?${search}`;
    }
    return finalURL;
  }
  function mergeHeaders(...allHeaders) {
    const finalHeaders = new Headers();
    for (const h of allHeaders) {
      if (!h || typeof h !== "object") {
        continue;
      }
      const iterator = h instanceof Headers ? h.entries() : Object.entries(h);
      for (const [k, v] of iterator) {
        if (v === null) {
          finalHeaders.delete(k);
        } else if (Array.isArray(v)) {
          for (const v2 of v) {
            finalHeaders.append(k, v2);
          }
        } else if (v !== void 0) {
          finalHeaders.set(k, v);
        }
      }
    }
    return finalHeaders;
  }
  function removeTrailingSlash(url) {
    if (url.endsWith("/")) {
      return url.substring(0, url.length - 1);
    }
    return url;
  }

  // frontend/api.ts
  var GatewayError = class extends Error {
    status;
    constructor(status) {
      super("Weather is temporarily unavailable. Try again.");
      this.name = "GatewayError";
      this.status = status;
    }
  };
  function createWeatherClient(baseUrl, fetcher = fetch) {
    const client = createClient({ baseUrl, fetch: fetcher });
    client.use({
      async onResponse({ response }) {
        if (response.ok) return response;
        try {
          await response.clone().json();
          return response;
        } catch {
          throw new GatewayError(response.status);
        }
      }
    });
    return client;
  }
  var LatestRequest = class {
    controller = null;
    start() {
      this.cancel();
      this.controller = new AbortController();
      return this.controller;
    }
    cancel() {
      this.controller?.abort();
      this.controller = null;
    }
    isCurrent(controller) {
      return this.controller === controller && !controller.signal.aborted;
    }
  };

  // frontend/requests.js
  var operations = [
    {
      tool: "get_weather",
      path: "/v1/weather",
      label: "Weather report",
      command: "weather",
      description: "Station conditions, the forecast and official alerts."
    },
    {
      tool: "get_hourly_forecast",
      path: "/v1/forecast/hourly",
      label: "Hourly forecast",
      command: "hourly",
      description: "Up to 24 forecast periods. Check each start time for gaps."
    },
    {
      tool: "get_active_alerts",
      path: "/v1/alerts",
      label: "Active alerts",
      command: "alerts",
      description: "Official alerts and instructions, even if the forecast is unavailable."
    },
    {
      tool: "search_cities",
      path: "/v1/cities",
      label: "City search",
      command: "cities",
      description: "Find a city by name or prefix and use its ID for a precise match."
    }
  ];
  function toolCall(id, name, args) {
    return { jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } };
  }
  function explorerPath(mode, tool, args) {
    const params = new URLSearchParams({ tool });
    for (const [key, value] of Object.entries(args)) {
      if (value !== void 0) params.append(key, String(value));
    }
    return "/developer#" + mode + "?" + params;
  }
  function parameters(op, args) {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(args)) {
      if (value === void 0) continue;
      params.set(op.tool === "search_cities" && name === "query" ? "q" : name, String(value));
    }
    return params;
  }
  function restPath(op, args) {
    return op.path + "?" + parameters(op, args);
  }
  function quote(value) {
    return "'" + value.replaceAll("'", "'\\''") + "'";
  }
  function curl(origin, op, args) {
    const lines = ["curl --get " + quote(origin + op.path)];
    for (const [key, value] of parameters(op, args)) {
      lines.push("  --data-urlencode " + quote(key + "=" + value));
    }
    return lines.join(" \\\n");
  }
  function cli(op, args) {
    const command = "weather-bridge " + op.command;
    if (op.tool === "search_cities") return command + " --json -- " + quote(args.query ?? "");
    const flags = " --units " + (args.units === "metric" ? "metric" : "us") + " --json";
    return command + flags + (args.cityId !== void 0 ? " --city-id " + args.cityId : " -- " + quote(args.city ?? ""));
  }
  function showCode(node, code) {
    if (code.length > 32e3) {
      node.textContent = code;
      return;
    }
    const fragment = node.ownerDocument.createDocumentFragment();
    const tokens = /"(?:\\.|[^"\\])*"|'[^']*'|--[a-z-]+|\b(?:curl|weather-bridge|true|false|null|\d+)\b/g;
    let at = 0;
    for (const match of code.matchAll(tokens)) {
      fragment.append(code.slice(at, match.index));
      const span = node.ownerDocument.createElement("span");
      const word = match[0];
      at = match.index + word.length;
      span.className = code[at] === ":" ? "key" : word.startsWith('"') || word.startsWith("'") ? "string" : "literal";
      span.textContent = word;
      fragment.append(span);
    }
    fragment.append(code.slice(at));
    node.replaceChildren(fragment);
  }
  function enableCopy(doc) {
    const feedback = doc.getElementById("copy-status");
    if (!feedback) return;
    const view = doc.defaultView;
    if (!view) return;
    let timer = 0;
    doc.addEventListener("click", async (event) => {
      const button = event.target instanceof view.Element ? event.target.closest("button[data-copy]") : null;
      if (!button) return;
      const target = doc.getElementById(button.getAttribute("data-copy") ?? "");
      if (!target?.textContent) return;
      view.clearTimeout(timer);
      try {
        await view.navigator.clipboard.writeText(target.textContent);
        feedback.textContent = "Copied to clipboard";
      } catch {
        const details = target.closest("details");
        if (details) details.open = true;
        view.getSelection()?.selectAllChildren(target);
        feedback.textContent = "Clipboard unavailable. Copy the selected text manually.";
      }
      timer = view.setTimeout(() => {
        feedback.textContent = "";
      }, 3e3);
    });
  }
  function bindTabs(tabs, onSelect) {
    for (const [index, tab] of tabs.entries()) {
      tab.addEventListener("click", () => onSelect(index));
      tab.addEventListener("keydown", (event) => {
        const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : event.key === "ArrowRight" ? (index + 1) % tabs.length : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length : null;
        if (next === null) return;
        event.preventDefault();
        onSelect(next);
        tabs[next]?.focus();
      });
    }
  }

  // frontend/weather-page.ts
  var cityArtwork = /* @__PURE__ */ new Map([
    [4250542, "/assets/old-state-capitol.webp"],
    // Springfield, IL
    [4335045, "/assets/crescent-city-connection.webp"],
    // New Orleans, LA
    [4508722, "/assets/roebling-bridge.webp"],
    // Cincinnati, OH
    [4560349, "/assets/ben-franklin-bridge.webp"],
    // Philadelphia, PA
    [4574324, "/assets/ravenel-bridge.webp"],
    // Charleston, SC
    [4671654, "/assets/congress-avenue-bridge.webp"],
    // Austin, TX
    [4887398, "/assets/dusable-bridge.webp"],
    // Chicago, IL
    [4930956, "/assets/zakim-bridge.webp"],
    // Boston, MA
    [4990729, "/assets/ambassador-bridge.webp"],
    // Detroit, MI
    [5037649, "/assets/stone-arch-bridge.webp"],
    // Minneapolis, MN
    [5128581, "/assets/brooklyn-bridge.webp"],
    // New York City, NY
    [5206379, "/assets/roberto-clemente-bridge.webp"],
    // Pittsburgh, PA
    [5391959, "/assets/golden-gate-bridge.svg"],
    // San Francisco, CA
    [5746545, "/assets/st-johns-bridge.webp"],
    // Portland, OR
    [5809844, "/assets/fremont-bridge.webp"]
    // Seattle, WA
  ]);
  function mountWeatherPage(environment, onLocation) {
    const {
      document: document2,
      location: location2,
      HTMLInputElement,
      HTMLSelectElement,
      HTMLButtonElement,
      fetch: fetch2,
      Date,
      setTimeout,
      clearTimeout
    } = environment;
    const api = createWeatherClient(location2.origin, fetch2);
    const searchRequests = new LatestRequest();
    function $(id) {
      const node = document2.getElementById(id);
      if (!node) throw new Error(`Missing page element: ${id}`);
      return node;
    }
    function input(id) {
      const node = $(id);
      if (!(node instanceof HTMLInputElement)) throw new Error(`Invalid input: ${id}`);
      return node;
    }
    function select(id) {
      const node = $(id);
      if (!(node instanceof HTMLSelectElement)) throw new Error(`Invalid select: ${id}`);
      return node;
    }
    function button(id) {
      const node = $(id);
      if (!(node instanceof HTMLButtonElement)) throw new Error(`Invalid button: ${id}`);
      return node;
    }
    const cityInput = input("city");
    const unitsInput = select("units");
    const go = button("go");
    const artwork = $("city-art");
    let selected = null;
    let lastQuery = { city: cityInput.value };
    let timer;
    let reportZone = "UTC";
    const text = (id, value) => {
      $(id).textContent = value;
    };
    function el(tag, className, value) {
      const node = document2.createElement(tag);
      if (className) node.className = className;
      if (value !== void 0) node.textContent = value;
      return node;
    }
    function units() {
      return unitsInput.value === "metric" ? "metric" : "us";
    }
    function time(value, options = {}) {
      if (!value) return "Unavailable";
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return "Unavailable";
      return new Intl.DateTimeFormat("en-US", { timeZone: reportZone, ...options }).format(date);
    }
    function periodLabel(period) {
      if (period.name?.trim()) return period.name;
      const start = time(period.startsAt, { weekday: "short", hour: "numeric" });
      return start === "Unavailable" ? "Forecast" : start;
    }
    function validZone(zone) {
      if (!zone) return "UTC";
      try {
        new Intl.DateTimeFormat("en-US", { timeZone: zone });
        return zone;
      } catch {
        return "UTC";
      }
    }
    function quantity(q) {
      return q && typeof q.value === "number" ? `${Math.round(q.value)} ${q.unit}` : "Unavailable";
    }
    function updateExample() {
      onLocation?.({ city: cityInput.value.trim(), cityId: selected?.id, units: units() });
    }
    function choices(matches, explicit = false) {
      const cities = matches.filter((city) => Number.isSafeInteger(city.id) && city.id > 0);
      $("suggestions").className = explicit ? "suggestions explicit" : "suggestions";
      $("suggestions").replaceChildren();
      for (const city of cities) {
        const button2 = el("button", null, `${city.name}, ${city.state}`);
        button2.type = "button";
        button2.append(el("span", null, `${city.stateName} \xB7 ${city.country} \xB7 ID ${city.id}`));
        button2.addEventListener("click", (event) => {
          selected = city;
          cityInput.value = `${city.name}, ${city.state}`;
          if (event.detail === 0) cityInput.focus();
          closeChoices();
          updateExample();
          void load({ cityId: city.id });
        });
        $("suggestions").append(button2);
      }
      $("suggestions").hidden = !cities.length;
      if (explicit && cities.length && document2.activeElement instanceof HTMLButtonElement && $("search-area").contains(document2.activeElement))
        $("suggestions").querySelector("button")?.focus();
      text(
        "choice-count",
        cities.length ? `${cities.length} matching ${cities.length === 1 ? "city" : "cities"}. Use the down arrow to choose.` : ""
      );
    }
    function closeChoices() {
      clearTimeout(timer);
      searchRequests.cancel();
      $("suggestions").hidden = true;
      text("choice-count", "");
    }
    function dismissOutside(event) {
      if (!event.composedPath().includes($("search-area"))) closeChoices();
    }
    document2.addEventListener("pointerdown", dismissOutside);
    document2.addEventListener("focusin", dismissOutside);
    cityInput.addEventListener("input", () => {
      selected = null;
      closeChoices();
      updateExample();
      timer = setTimeout(async () => {
        if (cityInput.value.trim().length < 2) {
          closeChoices();
          return;
        }
        const controller = searchRequests.start();
        try {
          const { data } = await api.GET("/v1/cities", {
            params: { query: { q: cityInput.value } },
            signal: controller.signal
          });
          if (searchRequests.isCurrent(controller)) choices(data?.data || []);
        } catch {
          if (searchRequests.isCurrent(controller)) closeChoices();
        }
      }, 200);
    });
    cityInput.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeChoices();
      if (event.key === "ArrowDown" && !$("suggestions").hidden) {
        event.preventDefault();
        $("suggestions").querySelector("button")?.focus();
      }
    });
    $("suggestions").addEventListener("keydown", (event) => {
      const buttons = [...$("suggestions").querySelectorAll("button")];
      const index = buttons.findIndex((button2) => button2 === document2.activeElement);
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        buttons[(index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length]?.focus();
      }
      if (event.key === "Escape") {
        closeChoices();
        cityInput.focus();
      }
    });
    $("search").addEventListener("submit", (event) => {
      event.preventDefault();
      closeChoices();
      updateExample();
      void load(selected ? { cityId: selected.id } : { city: cityInput.value.trim() });
    });
    $("examples").addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLButtonElement)) return;
      selected = null;
      cityInput.value = target.value;
      closeChoices();
      updateExample();
      void load({ city: target.value });
    });
    unitsInput.addEventListener("change", () => {
      updateExample();
      if (displayedReport || weatherController) void load(lastQuery);
    });
    const REFRESH_MS = 12e4, REQUEST_TIMEOUT_MS = 55e3;
    let refreshTimer;
    let expiryTimer;
    let displayedReport = null;
    let alertViews = [];
    let weatherController = null;
    let freshUntil = 0, reportExpired = false;
    function freshness() {
      if (!displayedReport) return;
      const expired = reportExpired || Date.now() >= freshUntil;
      text(
        "freshness",
        `Report assembled ${time(displayedReport.assembledAt, { hour: "numeric", minute: "2-digit", second: "2-digit" })} \xB7 ${expired ? "Weather needs refresh" : "Refreshes automatically while this tab is visible"}`
      );
      const badge = $("alertBadge"), d = displayedReport;
      badge.className = "tag" + (expired || d.alerts.length || d.alertsStatus !== "checked" ? " warning" : "");
      badge.textContent = expired ? d.alerts.length ? `Previous alerts \xB7 ${d.alerts.length}` : "Alerts need refresh" : d.alertsStatus !== "checked" ? "Alerts unavailable" : d.alerts.length ? `${d.alerts.length} active alert${d.alerts.length === 1 ? "" : "s"}` : "No active alerts";
      const c = d.current;
      text("observation-label", "Station observation");
      $("observation-label").className = "eyebrow";
      if (c) {
        const observed = Date.parse(c.observedAt);
        const stale = c.stale || !Number.isFinite(observed) || Date.now() - observed > 72e5;
        if (stale) {
          text("observation-label", "Older observation");
          $("observation-label").className = "eyebrow warning";
        }
        text(
          "observed",
          `${stale ? "Older observation \xB7 " : ""}${time(c.observedAt, { weekday: "short", hour: "numeric", minute: "2-digit" })} \xB7 Station ${c.station}, ${c.stationDistanceKm} km away`
        );
      }
    }
    function scheduleRefresh(delay = REFRESH_MS) {
      clearTimeout(refreshTimer);
      clearTimeout(expiryTimer);
      if (displayedReport && !reportExpired && freshUntil > Date.now()) {
        expiryTimer = setTimeout(freshness, freshUntil - Date.now());
      }
      refreshTimer = setTimeout(() => {
        freshness();
        if (!document2.hidden && !weatherController) void load(lastQuery, { refresh: true });
      }, delay);
    }
    document2.addEventListener("visibilitychange", () => {
      freshness();
      if (!document2.hidden && displayedReport && !weatherController && (reportExpired || Date.now() >= freshUntil))
        void load(lastQuery, { refresh: true });
    });
    async function load(query, { refresh = false } = {}) {
      clearTimeout(refreshTimer);
      weatherController?.abort();
      const controller = new AbortController();
      weatherController = controller;
      let timedOut = false;
      let failureMessage = "Weather is temporarily unavailable. Try again.";
      const requestTimer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, REQUEST_TIMEOUT_MS);
      lastQuery = query;
      go.disabled = true;
      text(
        "status",
        refresh ? "Refreshing weather and official alerts\u2026" : "Checking the forecast, nearby stations, and official alerts\u2026"
      );
      $("status").className = "status";
      if (!refresh) {
        clearTimeout(expiryTimer);
        displayedReport = null;
        $("weather").hidden = true;
        artwork.hidden = true;
      }
      freshness();
      try {
        const request = { ...query, units: units() };
        const {
          data,
          error,
          response: res
        } = await api.GET("/v1/weather", {
          params: { query: request },
          signal: controller.signal
        });
        if (controller !== weatherController) return;
        if (!res.ok || !data) {
          const first = error?.errors?.[0];
          if (!refresh && (!query.city || query.city === cityInput.value.trim()))
            choices(first?.choices || [], true);
          failureMessage = first?.detail || failureMessage;
          throw new Error(failureMessage);
        }
        const body = data;
        render(body.data);
        displayedReport = body.data;
        reportExpired = false;
        const cacheControl = res.headers.get("Cache-Control") || "";
        const maxAge = cacheControl.match(/(?:^|[,\s])max-age=(\d+)/);
        const age = Math.max(0, Number(res.headers.get("Age")) || 0);
        const remaining = maxAge ? Math.max(0, Number(maxAge[1]) - age) * 1e3 : REFRESH_MS;
        const assembled = Date.parse(body.data.assembledAt);
        const sent = Date.parse(res.headers.get("Date") || "");
        const serverAge = Number.isFinite(assembled) && Number.isFinite(sent) ? Math.max(0, sent - assembled) + age * 1e3 : Number.isFinite(assembled) ? age * 1e3 : REFRESH_MS;
        freshUntil = Date.now() + Math.min(remaining, Math.max(0, REFRESH_MS - serverAge));
        freshness();
        text("status", "");
        $("report-request").setAttribute("href", explorerPath("rest", "get_weather", request));
        $("overview").setAttribute("data-compact", "");
        $("weather").hidden = false;
        scheduleRefresh(Math.max(1e4, Math.min(REFRESH_MS, freshUntil - Date.now())));
      } catch (e) {
        if (controller !== weatherController) return;
        if (!(e instanceof Error) || e.name !== "AbortError" || timedOut) {
          if (refresh && displayedReport) {
            reportExpired = true;
            freshness();
            scheduleRefresh();
          }
          text(
            "status",
            `${timedOut ? "Weather refresh timed out. Please retry." : failureMessage}${refresh ? " Displayed weather may be out of date; retrying automatically." : ""}`
          );
          $("status").className = "status error";
        }
      } finally {
        clearTimeout(requestTimer);
        if (controller === weatherController) {
          weatherController = null;
          go.disabled = false;
        }
      }
    }
    function render(d) {
      reportZone = validZone(d.location.timeZone);
      const image = d.location.cityId === null ? void 0 : cityArtwork.get(d.location.cityId);
      artwork.hidden = image === void 0;
      if (image !== void 0) artwork.setAttribute("src", image);
      text("location", d.location.name);
      text(
        "locationNote",
        `${d.location.precision === "city-center" ? "City center" : "Selected coordinates"} \xB7 ${d.location.latitude.toFixed(3)}, ${d.location.longitude.toFixed(3)} \xB7 ${reportZone}`
      );
      const current = d.current;
      if (current) {
        $("temperature").replaceChildren(
          el(
            "span",
            null,
            current.temperature ? String(Math.round(current.temperature.value)) : "\u2014"
          ),
          el("small", null, current.temperature?.unit || "")
        );
        text("condition", current.condition || "Conditions unavailable");
        text("wind", quantity(current.windSpeed));
        text(
          "humidity",
          typeof current.humidityPercent === "number" ? `${Math.round(current.humidityPercent)}%` : "Unavailable"
        );
      } else {
        text("temperature", "\u2014");
        text("condition", "Observation unavailable");
        text("wind", "\u2014");
        text("humidity", "\u2014");
        text("observed", "See the forecast alongside.");
      }
      const firstPeriod = d.forecast[0];
      text(
        "outlookTitle",
        firstPeriod ? `${periodLabel(firstPeriod)}: ${firstPeriod.condition?.trim() || "Conditions unavailable"}` : "Forecast"
      );
      text("summary", d.summary);
      $("proseUnits").hidden = d.units !== "metric";
      text(
        "issued",
        `Forecast issued ${time(d.sources.forecast.issuedAt, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
      );
      renderAlerts(d);
      $("warnings").replaceChildren(...d.warnings.map((warning) => el("p", null, warning)));
      renderHours(d.hourly);
      $("days").replaceChildren();
      for (const period of d.forecast.filter((period2) => period2.isDaytime).slice(0, 4)) {
        const card = el("article", "day");
        card.append(
          el("h4", null, periodLabel(period)),
          el("div", "value", quantity(period.temperature)),
          el("p", null, period.condition?.trim() || "Conditions unavailable"),
          el("p", null, `Wind ${period.wind || "unavailable"}`)
        );
        $("days").append(card);
      }
    }
    function alertKeys(alerts) {
      const idKey = (alert) => JSON.stringify(["id", alert.id]);
      const eventKey = (alert) => JSON.stringify(["event", alert.event, alert.effectiveAt]);
      const counts = /* @__PURE__ */ new Map();
      const count = (key) => counts.set(key, (counts.get(key) ?? 0) + 1);
      for (const alert of alerts) {
        if (alert.id) count(idKey(alert));
        count(eventKey(alert));
      }
      return alerts.map((alert) => {
        if (!alert.id && (!alert.event || !alert.effectiveAt)) return null;
        const key = alert.id ? idKey(alert) : eventKey(alert);
        return counts.get(key) === 1 ? key : null;
      });
    }
    function renderAlerts(d) {
      const from = displayedReport?.location;
      const sameLocation = from?.name === d.location.name && from.cityId === d.location.cityId && from.latitude === d.location.latitude && from.longitude === d.location.longitude;
      const previous = sameLocation ? alertViews : [];
      const openKeys = new Set(previous.filter((v) => v.details.open).map((v) => v.key));
      const focusedKey = previous.find((v) => v.summary === document2.activeElement)?.key;
      const keys = alertKeys(d.alerts);
      alertViews = d.alerts.map((alert, index) => {
        const key = keys[index] ?? null;
        const details = el("details", "alert");
        const label = alert.headline || alert.event || "Weather alert";
        const summary = el("summary", null, label);
        details.append(
          summary,
          el("pre", null, alert.description || ""),
          el("pre", null, alert.instruction || "")
        );
        details.open = key !== null && openKeys.has(key);
        return { key, details, summary };
      });
      $("alerts").replaceChildren(...alertViews.map((v) => v.details));
      if (focusedKey) {
        alertViews.find((v) => v.key === focusedKey)?.summary.focus({ preventScroll: true });
      }
    }
    function sampleHours(periods) {
      const hourMs = 36e5;
      const stepMs = 3 * hourMs;
      let run = 0;
      const hours = periods.map((period) => ({ period, at: Date.parse(period.startsAt ?? "") })).filter(({ at }) => !Number.isNaN(at)).sort((a, b) => a.at - b.at).map((hour, index, all) => {
        const previous = all[index - 1];
        if (previous && hour.at - previous.at > hourMs) run += 1;
        return { ...hour, run };
      });
      const start = hours[0]?.at ?? 0;
      const end = hours.at(-1)?.at ?? 0;
      const slots = Array.from({ length: 8 }, (_, slot) => start + slot * stepMs).filter(
        (at) => hours.length > 0 && at < end + hourMs
      );
      const samples = slots.flatMap((slotAt, slot) => {
        const hour = hours.find(({ at }) => at <= slotAt && slotAt < at + hourMs);
        return hour ? [{ ...hour, slot, offset: (hour.at - start) / stepMs }] : [];
      });
      return { samples, slots };
    }
    function renderHours(periods) {
      $("chart").replaceChildren();
      $("hours").replaceChildren();
      const { samples, slots } = sampleHours(periods);
      if (!samples.length) {
        text("chart", "Hourly forecast is unavailable.");
        return;
      }
      for (const [index, slot] of slots.entries()) {
        const period = samples.find((sample) => sample.slot === index)?.period;
        const startsAt = period?.startsAt ?? new Date(slot).toISOString();
        const cell = el("div", "hour", time(startsAt, { hour: "numeric" }));
        if (!period) {
          cell.append(el("strong", null, "\u2014"), el("div", "precip", "Hour unavailable"));
          $("hours").append(cell);
          continue;
        }
        cell.append(
          el(
            "strong",
            null,
            period.temperature ? `${Math.round(period.temperature.value)}\xB0` : "\u2014"
          ),
          el(
            "div",
            "precip",
            period.precipitationProbabilityPercent === null ? "Precip. unknown" : `${period.precipitationProbabilityPercent}% precip.`
          )
        );
        cell.title = period.condition?.trim() || "Conditions unavailable";
        if (slots.length === 1) cell.append(el("span", "note", cell.title));
        $("hours").append(cell);
      }
      const known = samples.flatMap(
        ({ period, ...sample }) => typeof period.temperature?.value === "number" ? [{ ...sample, value: period.temperature.value }] : []
      );
      if (known.length < 2) return;
      const values = known.map((sample) => sample.value);
      const ns = "http://www.w3.org/2000/svg";
      const svg = document2.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", "0 0 800 130");
      svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", "Hourly temperature trend");
      const low = Math.min(...values) - 3;
      const high = Math.max(...values) + 3;
      const points = known.map((sample) => ({
        ...sample,
        x: 50 + sample.offset * 100,
        y: 105 - (sample.value - low) / (high - low) * 80
      }));
      const segments = [];
      for (const point of points) {
        const segment = segments.at(-1);
        const last = segment?.at(-1);
        if (segment && last?.run === point.run && last.slot + 1 === point.slot) {
          segment.push(point);
        } else {
          segments.push([point]);
        }
      }
      for (const segment of segments) {
        const [first, last] = [segment[0], segment.at(-1)];
        if (!first || !last || first === last) continue;
        const area = document2.createElementNS(ns, "path");
        area.setAttribute(
          "d",
          `M${first.x} 130 L${segment.map(({ x, y }) => `${x} ${y}`).join(" L")} L${last.x} 130 Z`
        );
        area.setAttribute("fill", "var(--brand-soft)");
        svg.append(area);
        const line = document2.createElementNS(ns, "polyline");
        line.setAttribute("points", segment.map(({ x, y }) => `${x},${y}`).join(" "));
        line.setAttribute("fill", "none");
        line.setAttribute("stroke", "var(--accent)");
        line.setAttribute("stroke-width", "2.5");
        svg.append(line);
      }
      for (const { x, y } of points) {
        const dot = document2.createElementNS(ns, "circle");
        dot.setAttribute("cx", String(x));
        dot.setAttribute("cy", String(y));
        dot.setAttribute("r", "4");
        dot.setAttribute("fill", "var(--accent)");
        svg.append(dot);
      }
      $("chart").append(svg);
    }
    updateExample();
  }

  // frontend/quickstart.ts
  function mountQuickstart(doc, origin) {
    function node(id) {
      const element = doc.getElementById(id);
      if (!element) throw new Error("Missing example element: " + id);
      return element;
    }
    const tabs = Array.from(doc.querySelectorAll("#formats [role=tab]"));
    const list = node("operations");
    const panel = node("example-panel");
    const example = node("example");
    const explorer = node("open-explorer");
    const json = node("jsonLink");
    let selected = 0;
    let format = 0;
    let place;
    const buttons = operations.map((op, index) => {
      const button = doc.createElement("button");
      const label = doc.createElement("strong");
      label.textContent = op.label;
      const path = doc.createElement("code");
      path.textContent = op.path;
      button.append(label, path);
      button.addEventListener("click", () => {
        selected = index;
        update();
      });
      list.append(button);
      return button;
    });
    function update() {
      const op = operations[selected];
      const tab = tabs[format];
      if (!op || !tab) return;
      tabs.forEach((button, index) => {
        button.tabIndex = index === format ? 0 : -1;
        button.setAttribute("aria-selected", String(index === format));
      });
      panel.setAttribute("aria-labelledby", tab.id);
      buttons.forEach(
        (button, index) => button.setAttribute("aria-pressed", String(index === selected))
      );
      const { city, cityId, units } = place;
      const args = op.tool === "search_cities" ? { query: city } : cityId !== void 0 ? { cityId, units } : { city, units };
      const path = restPath(op, args);
      const mode = tab.dataset.format;
      const code = mode === "mcp" ? JSON.stringify(toolCall(1, op.tool, args), null, 2) : mode === "cli" ? cli(op, args) : curl(origin, op, args);
      const hasCity = Boolean(city);
      showCode(example, hasCity ? code : "Enter a city above to build a request.");
      node("example-copy").toggleAttribute("disabled", !hasCity);
      json.hidden = !hasCity;
      explorer.hidden = !hasCity;
      json.setAttribute("href", path);
      explorer.setAttribute("href", explorerPath(mode === "mcp" ? "mcp" : "rest", op.tool, args));
      node("example-description").textContent = mode === "cli" ? "Run with the weather-bridge binary on your PATH." : op.description;
    }
    bindTabs(tabs, (index) => {
      format = index;
      update();
    });
    enableCopy(doc);
    return (current) => {
      place = current;
      update();
    };
  }

  // web/weather.ts
  mountWeatherPage(globalThis, mountQuickstart(document, location.origin));
})();
