/* WAnis polyfills for older browsers (ES5-safe)
 * Chạy trước wanis.js để đảm bảo các tính năng ES2022 có sẵn.
 * Không sửa gì nếu trình duyệt đã hỗ trợ.
 */
(function () {
  "use strict";

  // Object.hasOwn(obj, key) - ES2022
  if (typeof Object.hasOwn !== "function") {
    Object.hasOwn = function (obj, key) {
      if (obj === null || obj === undefined) {
        throw new TypeError("Cannot convert undefined or null to object");
      }
      return Object.prototype.hasOwnProperty.call(Object(obj), key);
    };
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
      writable: true,
      configurable: true
    });
  }

  // String.prototype.at(n) - ES2022 (it nua, cho chac)
  if (typeof String.prototype.at !== "function") {
    Object.defineProperty(String.prototype, "at", {
      value: function (n) {
        var len = this.length;
        var idx = n < 0 ? len + n : n;
        if (idx < 0 || idx >= len) return undefined;
        return this.charAt(idx);
      },
      writable: true,
      configurable: true
    });
  }

  // Error.cause - ES2022
  // Khong the polyfill hoan hao constructor built-in, nhung co the gan cause
  // cho instance sau khi tao. WAnis chi doc err.cause de debug -> du dung.
  try {
    var testErr = new Error("x", { cause: 1 });
    if (testErr.cause !== 1) {
      var NativeError = Error;
      var PatchedError = function (msg, opts) {
        var e = new NativeError(msg);
        if (opts && typeof opts === "object" && "cause" in opts) {
          try {
            Object.defineProperty(e, "cause", {
              value: opts.cause,
              writable: true,
              configurable: true,
              enumerable: false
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
    }
  } catch (_) {
    // Neu tao Error voi options khong throw, browser da ho tro (hoac khong the polyfill).
    // Bo qua - WAnis khong bat buoc phai co cause.
  }

  // structuredClone - Chrome 98+ (tranh crash tren may cu)
  if (typeof window.structuredClone !== "function") {
    window.structuredClone = function (value) {
      // Fallback: JSON cho plain object/array. WAnis chi clone commands[] (plain data).
      return JSON.parse(JSON.stringify(value));
    };
  }

  // Array.prototype.findLast / findLastIndex - ES2023 (an toan de them)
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
  }

  // toSorted / toReversed / with - ES2023 (chi them neu thieu)
  if (typeof Array.prototype.toReversed !== "function") {
    Object.defineProperty(Array.prototype, "toReversed", {
      value: function () {
        var out = new Array(this.length);
        for (var i = 0; i < this.length; i++) out[i] = this[this.length - 1 - i];
        return out;
      },
      writable: true, configurable: true
    });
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
  }
})();
