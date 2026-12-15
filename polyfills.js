/* WAnis polyfills for older browsers (ES5-safe)
 * Chay truoc wanis.js. Track polyfill da apply vao window.__wanisPolyfills.
 */
(function () {
  "use strict";
  window.__wanisPolyfills = window.__wanisPolyfills || [];

  // Object.hasOwn(obj, key) - ES2022
  if (typeof Object.hasOwn !== "function") {
    Object.hasOwn = function (obj, key) {
      if (obj === null || obj === undefined) {
        throw new TypeError("Cannot convert undefined or null to object");
      }
      return Object.prototype.hasOwnProperty.call(Object(obj), key);
    };
    window.__wanisPolyfills.push(["Object.hasOwn", true]);
  } else {
    window.__wanisPolyfills.push(["Object.hasOwn", false]);
  }

  // Array.prototype.at(n) - ES2022
  if (typeof Array.prototype.at !== "function") {
    Object.defineProperty(Array.prototype, "at", {
      value: function (n) {
        var len = this.length;
        var idx = n < 0 ? len + n : n;
        if (idx < 0 || idx >= len) return undefined;
        return this[idx];
      },
      writable: true, configurable: true
    });
    window.__wanisPolyfills.push(["Array.at", true]);
  } else {
    window.__wanisPolyfills.push(["Array.at", false]);
  }

  // String.prototype.at(n)
  if (typeof String.prototype.at !== "function") {
    Object.defineProperty(String.prototype, "at", {
      value: function (n) {
        var len = this.length;
        var idx = n < 0 ? len + n : n;
        if (idx < 0 || idx >= len) return undefined;
        return this.charAt(idx);
      },
      writable: true, configurable: true
    });
    window.__wanisPolyfills.push(["String.at", true]);
  } else {
    window.__wanisPolyfills.push(["String.at", false]);
  }

  // Error.cause - ES2022
  try {
    var testErr = new Error("x", { cause: 1 });
    if (testErr.cause === 1) {
      window.__wanisPolyfills.push(["Error.cause", false]);
    } else {
      var NativeError = Error;
      var PatchedError = function (msg, opts) {
        var e = new NativeError(msg);
        if (opts && typeof opts === "object" && "cause" in opts) {
          try {
            Object.defineProperty(e, "cause", {
              value: opts.cause, writable: true, configurable: true, enumerable: false
            });
          } catch (_) {
            e.cause = opts.cause;
          }
        }
        return e;
      };
      PatchedError.prototype = NativeError.prototype;
      try { PatchedError.captureStackTrace = NativeError.captureStackTrace; } catch (_) {}
      window.Error = PatchedError;
      window.__wanisPolyfills.push(["Error.cause", true]);
    }
  } catch (_) {
    window.__wanisPolyfills.push(["Error.cause", false]);
  }

  // structuredClone - Chrome 98+
  if (typeof window.structuredClone !== "function") {
    window.structuredClone = function (value) {
      return JSON.parse(JSON.stringify(value));
    };
    window.__wanisPolyfills.push(["structuredClone", true]);
  } else {
    window.__wanisPolyfills.push(["structuredClone", false]);
  }

  // Array.prototype.findLast / findLastIndex
  if (typeof Array.prototype.findLast !== "function") {
    Object.defineProperty(Array.prototype, "findLast", {
      value: function (predicate, thisArg) {
        for (var i = this.length - 1; i >= 0; i--) {
          if (predicate.call(thisArg, this[i], i, this)) return this[i];
        }
        return undefined;
      },
      writable: true, configurable: true
    });
    window.__wanisPolyfills.push(["Array.findLast", true]);
  } else {
    window.__wanisPolyfills.push(["Array.findLast", false]);
  }
  if (typeof Array.prototype.findLastIndex !== "function") {
    Object.defineProperty(Array.prototype, "findLastIndex", {
      value: function (predicate, thisArg) {
        for (var i = this.length - 1; i >= 0; i--) {
          if (predicate.call(thisArg, this[i], i, this)) return i;
        }
        return -1;
      },
      writable: true, configurable: true
    });
    window.__wanisPolyfills.push(["Array.findLastIndex", true]);
  } else {
    window.__wanisPolyfills.push(["Array.findLastIndex", false]);
  }

  // toReversed / toSorted
  if (typeof Array.prototype.toReversed !== "function") {
    Object.defineProperty(Array.prototype, "toReversed", {
      value: function () {
        var out = new Array(this.length);
        for (var i = 0; i < this.length; i++) out[i] = this[this.length - 1 - i];
        return out;
      },
      writable: true, configurable: true
    });
    window.__wanisPolyfills.push(["Array.toReversed", true]);
  } else {
    window.__wanisPolyfills.push(["Array.toReversed", false]);
  }
  if (typeof Array.prototype.toSorted !== "function") {
    Object.defineProperty(Array.prototype, "toSorted", {
      value: function (compareFn) {
        var copy = this.slice();
        copy.sort(compareFn);
        return copy;
      },
      writable: true, configurable: true
    });
    window.__wanisPolyfills.push(["Array.toSorted", true]);
  } else {
    window.__wanisPolyfills.push(["Array.toSorted", false]);
  }
})();
