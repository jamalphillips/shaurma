(function () {
  "use strict";

  var menuData = window.MAZBURGER_MENU || { currency: "₽", categories: [], addons: [] };
  var categories = Array.isArray(menuData.categories) ? menuData.categories : [];
  var addons = Array.isArray(menuData.addons) ? menuData.addons : [];
  var currency = menuData.currency || "₽";
  var storageKey = "mazburger-cart-v1";
  var storageVersion = 1;

  var itemIndex = {};
  var itemHasAddons = {};
  var addonIndex = {};

  addons.forEach(function (addon) {
    if (addon && addon.id) addonIndex[addon.id] = addon;
  });

  categories.forEach(function (category) {
    (category.items || []).forEach(function (item) {
      itemIndex[item.id] = item;
      itemHasAddons[item.id] = Boolean(category.withAddons);
    });
  });

  var activeCategoryId = categories.length ? categories[0].id : null;
  var selectedAddons = {};
  var cart = loadCart();
  var lastFocusedElement = null;
  var toastTimer = null;

  var tabsContainer = document.getElementById("menu-tabs");
  var panelsContainer = document.getElementById("menu-panels");
  var menuEmpty = document.getElementById("menu-empty");
  var drawer = document.getElementById("cart-drawer");
  var backdrop = document.querySelector(".cart-backdrop");
  var cartBody = document.getElementById("cart-body");
  var drawerTotal = document.getElementById("cart-drawer-total");
  var orderStatus = document.getElementById("order-status");
  var nameInput = document.getElementById("order-name");
  var addressInput = document.getElementById("order-address");
  var addressWrap = document.getElementById("order-address-wrap");
  var pickupNote = document.getElementById("pickup-address-note");
  var methodInputs = Array.prototype.slice.call(document.querySelectorAll('input[name="delivery-method"]'));
  var copyHint = document.getElementById("copy-hint");
  var commentField = document.getElementById("order-comment");
  var toast = document.getElementById("toast");

  function makeLineKey(itemId, addonIds) {
    var sorted = (addonIds || []).slice().sort();
    return itemId + "|" + sorted.join("|");
  }

  function normalizeAddonIds(ids) {
    var seen = {};
    var result = [];
    ids.forEach(function (id) {
      if (!seen[id]) {
        seen[id] = true;
        result.push(id);
      }
    });
    return result.sort();
  }

  function validateSavedLine(entry) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
    if (typeof entry.id !== "string" || !itemIndex[entry.id]) return null;
    if (typeof entry.qty !== "number" || !isFinite(entry.qty)) return null;
    if (Math.floor(entry.qty) !== entry.qty || entry.qty < 1 || entry.qty > 99) return null;
    if (!Array.isArray(entry.addons)) return null;

    var allowed = itemHasAddons[entry.id];
    for (var i = 0; i < entry.addons.length; i++) {
      var addonId = entry.addons[i];
      if (typeof addonId !== "string" || !addonIndex[addonId] || !allowed) return null;
    }

    var cleanAddons = normalizeAddonIds(entry.addons);
    return {
      itemId: entry.id,
      addons: cleanAddons,
      qty: entry.qty
    };
  }

  function loadCart() {
    try {
      var raw = localStorage.getItem(storageKey);
      if (!raw) return {};
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
      if (parsed.version !== storageVersion || !Array.isArray(parsed.items)) return {};

      var result = {};
      for (var i = 0; i < parsed.items.length; i++) {
        var line = validateSavedLine(parsed.items[i]);
        if (!line) return {};
        var key = makeLineKey(line.itemId, line.addons);
        if (result[key]) {
          var mergedQty = result[key].qty + line.qty;
          if (mergedQty > 99) return {};
          result[key].qty = mergedQty;
        } else {
          result[key] = line;
        }
      }
      return result;
    } catch (error) {
      return {};
    }
  }

  function saveCart() {
    try {
      var items = Object.keys(cart).map(function (key) {
        var line = cart[key];
        return {
          id: line.itemId,
          addons: line.addons,
          qty: line.qty
        };
      });
      localStorage.setItem(storageKey, JSON.stringify({ version: storageVersion, items: items }));
    } catch (error) {
      // Cart continues to work in memory when storage is unavailable.
    }
  }

  function formatPrice(value) {
    return value.toLocaleString("ru-RU") + " " + currency;
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getUnitPrice(itemId, addonIds) {
    var item = itemIndex[itemId];
    if (!item) return 0;
    var total = item.price;
    (addonIds || []).forEach(function (addonId) {
      if (addonIndex[addonId]) total += addonIndex[addonId].price;
    });
    return total;
  }

  function getTotals() {
    var count = 0;
    var total = 0;
    Object.keys(cart).forEach(function (key) {
      var line = cart[key];
      count += line.qty;
      total += getUnitPrice(line.itemId, line.addons) * line.qty;
    });
    return { count: count, total: total };
  }

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.classList.remove("is-visible");
    }, 2200);
  }

  function renderTabs() {
    if (!categories.length) {
      tabsContainer.hidden = true;
      menuEmpty.hidden = false;
      return;
    }

    tabsContainer.innerHTML = categories.map(function (category) {
      var selected = category.id === activeCategoryId;
      return (
        '<button class="menu-tab" type="button" role="tab" id="tab-' + escapeHtml(category.id) + '"' +
        ' aria-controls="panel-' + escapeHtml(category.id) + '" aria-selected="' + selected + '"' +
        ' tabindex="' + (selected ? "0" : "-1") + '" data-category-id="' + escapeHtml(category.id) + '">' +
        '<span>' + escapeHtml(category.title) + '</span>' +
        '<span class="menu-tab-count">' + (category.items || []).length + '</span>' +
        '</button>'
      );
    }).join("");

    panelsContainer.innerHTML = categories.map(function (category) {
      var hidden = category.id !== activeCategoryId;
      var items = category.items || [];
      return (
        '<div class="menu-panel" role="tabpanel" id="panel-' + escapeHtml(category.id) + '"' +
        ' aria-labelledby="tab-' + escapeHtml(category.id) + '"' + (hidden ? " hidden" : "") + '>' +
        '<div class="menu-panel-header">' +
          '<h3>' + escapeHtml(category.title) + '</h3>' +
          '<p>' + escapeHtml(category.subtitle || "") + '</p>' +
        '</div>' +
        '<div class="menu-grid">' + items.map(function (item) {
          return renderCard(item, Boolean(category.withAddons));
        }).join("") + '</div>' +
        '</div>'
      );
    }).join("");
  }

  function renderAddonsBox(item) {
    var options = addons.map(function (addon) {
      var priceLabel = addon.price > 0 ? "+" + formatPrice(addon.price) : formatPrice(0);
      return (
        '<label class="addon-option" data-addon-option="' + escapeHtml(addon.id) + '">' +
          '<input type="checkbox" data-addon-input="' + escapeHtml(addon.id) + '" data-addon-item="' + escapeHtml(item.id) + '">' +
          '<span class="addon-option-name">' + escapeHtml(addon.name) + '</span>' +
          '<span class="addon-option-price">' + priceLabel + '</span>' +
        '</label>'
      );
    }).join("");

    return (
      '<div class="addons-box">' +
        '<button class="addons-toggle" type="button" data-toggle-addons="' + escapeHtml(item.id) + '" aria-expanded="false" aria-controls="addons-' + escapeHtml(item.id) + '">' +
          '<span data-addon-toggle-label="' + escapeHtml(item.id) + '">Добавки к шаурме</span>' +
          '<span class="addons-toggle-icon" aria-hidden="true">▾</span>' +
        '</button>' +
        '<div class="addons-options" id="addons-' + escapeHtml(item.id) + '" hidden>' + options + '</div>' +
      '</div>'
    );
  }

  function renderCard(item, withAddons) {
    var tagHtml = "";
    if (item.tag) {
      var tagClass = item.tag === "Хит" ? "item-tag item-tag--accent" : (item.tag === "Острое" ? "item-tag item-tag--spicy" : "item-tag");
      tagHtml = '<span class="' + tagClass + '">' + escapeHtml(item.tag) + '</span>';
    }
    var imageHtml = item.image
      ? '<img src="' + escapeHtml(item.image) + '" alt="' + escapeHtml(item.name) + '" loading="lazy" decoding="async">'
      : "";

    return (
      '<article class="menu-card" data-card-id="' + escapeHtml(item.id) + '" data-reveal>' +
        '<div class="menu-card-photo">' +
          imageHtml +
          (tagHtml ? '<div class="menu-card-tag">' + tagHtml + '</div>' : "") +
          '<span class="item-weight">' + escapeHtml(item.weight || "") + '</span>' +
        '</div>' +
        '<div class="menu-card-body">' +
          '<h4>' + escapeHtml(item.name) + '</h4>' +
          '<p class="menu-card-desc">' + escapeHtml(item.description) + '</p>' +
          (withAddons ? renderAddonsBox(item) : "") +
          '<div class="menu-card-bottom">' +
            '<span class="item-price" data-card-price="' + escapeHtml(item.id) + '">' + formatPrice(item.price) + '</span>' +
            '<button class="add-btn" type="button" data-add="' + escapeHtml(item.id) + '">' +
              '<span class="plus" aria-hidden="true">+</span> В заказ' +
            '</button>' +
          '</div>' +
        '</div>' +
      '</article>'
    );
  }

  var revealObserver = null;

  function observeReveals() {
    if (!revealObserver) return;
    var nodes = document.querySelectorAll("[data-reveal]:not(.reveal-armed)");
    Array.prototype.forEach.call(nodes, function (el) {
      el.classList.add("reveal-armed");
      revealObserver.observe(el);
    });
  }

  function setupReveals() {
    if (!("IntersectionObserver" in window)) return;
    revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          revealObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.06, rootMargin: "0px 0px -24px 0px" });
    observeReveals();
  }

  function renderExtraDynamicBits() {
    var chipsWrap = document.getElementById("bento-addon-chips");
    if (chipsWrap) {
      chipsWrap.innerHTML = addons.map(function (addon) {
        var price = addon.price > 0 ? "+" + formatPrice(addon.price) : formatPrice(0);
        return '<span class="bento-addon-chip">' + escapeHtml(addon.name) + ' <b>' + price + '</b></span>';
      }).join("");
    }
    var hitPrice = document.getElementById("hero-hit-price");
    if (hitPrice) {
      var hit = null;
      categories.some(function (category) {
        var found = (category.items || []).find(function (item) { return item.tag === "Хит"; });
        if (found) { hit = found; return true; }
        return false;
      });
      hitPrice.textContent = hit ? formatPrice(hit.price) : "";
    }
  }

  function bindTabKeyboard() {
    tabsContainer.addEventListener("keydown", function (event) {
      var keys = ["ArrowRight", "ArrowLeft", "Home", "End"];
      if (keys.indexOf(event.key) === -1) return;
      event.preventDefault();
      var tabs = Array.prototype.slice.call(tabsContainer.querySelectorAll('[role="tab"]'));
      if (!tabs.length) return;
      var currentIndex = tabs.indexOf(document.activeElement);
      var nextIndex = currentIndex;
      if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % tabs.length;
      if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
      if (event.key === "Home") nextIndex = 0;
      if (event.key === "End") nextIndex = tabs.length - 1;
      selectCategory(tabs[nextIndex].getAttribute("data-category-id"));
      tabs[nextIndex].focus();
    });
  }

  function selectCategory(id) {
    if (!itemCategoryExists(id)) return;
    activeCategoryId = id;
    Array.prototype.forEach.call(tabsContainer.querySelectorAll('[role="tab"]'), function (tab) {
      var isActive = tab.getAttribute("data-category-id") === id;
      tab.setAttribute("aria-selected", String(isActive));
      tab.setAttribute("tabindex", isActive ? "0" : "-1");
    });
    Array.prototype.forEach.call(panelsContainer.querySelectorAll('[role="tabpanel"]'), function (panel) {
      panel.hidden = panel.id !== "panel-" + id;
    });
  }

  function itemCategoryExists(id) {
    return categories.some(function (category) {
      return category.id === id;
    });
  }

  function refreshAddonUI(itemId) {
    var item = itemIndex[itemId];
    if (!item) return;
    var selected = selectedAddons[itemId] || [];
    var extra = selected.reduce(function (sum, addonId) {
      return sum + (addonIndex[addonId] ? addonIndex[addonId].price : 0);
    }, 0);

    var priceEl = document.querySelector('[data-card-price="' + itemId + '"]');
    if (priceEl) priceEl.textContent = formatPrice(item.price + extra);

    var label = document.querySelector('[data-addon-toggle-label="' + itemId + '"]');
    if (label) {
      label.textContent = selected.length ? "Добавки выбрано: " + selected.length : "Добавки к шаурме";
    }

    Array.prototype.forEach.call(document.querySelectorAll('[data-addon-item="' + itemId + '"]'), function (input) {
      var addonId = input.getAttribute("data-addon-input");
      var isChecked = selected.indexOf(addonId) !== -1;
      input.checked = isChecked;
      var option = input.closest(".addon-option");
      if (option) option.classList.toggle("is-checked", isChecked);
    });
  }

  function addItemWithSelectedAddons(itemId) {
    var item = itemIndex[itemId];
    if (!item) return;
    var chosen = itemHasAddons[itemId] ? normalizeAddonIds(selectedAddons[itemId] || []) : [];
    var key = makeLineKey(itemId, chosen);

    if (cart[key]) {
      cart[key].qty = Math.min(99, cart[key].qty + 1);
    } else {
      cart[key] = { itemId: itemId, addons: chosen, qty: 1 };
    }

    saveCart();
    renderCart();

    showToast(chosen.length ? item.name + " с добавками — в корзине" : item.name + " — в корзине");
  }

  function changeLineQuantity(key, delta) {
    if (!cart[key]) return;
    var next = cart[key].qty + delta;
    if (next <= 0) {
      delete cart[key];
    } else {
      cart[key].qty = Math.min(99, next);
    }
    saveCart();
    renderCart();
  }

  function removeLine(key) {
    if (!cart[key]) return;
    delete cart[key];
    saveCart();
    renderCart();
  }

  function renderCart() {
    setOrderStatus("", null);
    var totals = getTotals();

    Array.prototype.forEach.call(document.querySelectorAll("[data-cart-count]"), function (el) {
      el.textContent = totals.count;
      if (el.closest(".header-cart")) el.hidden = totals.count === 0;
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-cart-total]"), function (el) {
      el.textContent = formatPrice(totals.total);
    });

    document.querySelector("[data-floating-cart]").hidden = totals.count === 0;
    drawerTotal.textContent = formatPrice(totals.total);

    if (totals.count === 0) {
      cartBody.innerHTML =
        '<div class="cart-empty">' +
          '<svg aria-hidden="true"><use href="#icon-bag"></use></svg>' +
          '<h3>Корзина пуста</h3>' +
          '<p>Добавьте шаурму или бургер из меню.</p>' +
          '<button class="btn btn-secondary" type="button" data-go-menu>Открыть меню</button>' +
        '</div>';
      return;
    }

    cartBody.innerHTML = Object.keys(cart).map(function (key) {
      var line = cart[key];
      var item = itemIndex[line.itemId];
      if (!item) return "";
      var unitPrice = getUnitPrice(line.itemId, line.addons);
      var lineSum = unitPrice * line.qty;
      var addonsHtml = "";

      if (line.addons.length) {
        var names = line.addons.map(function (addonId) {
          return addonIndex[addonId] ? addonIndex[addonId].name : addonId;
        });
        addonsHtml = '<div class="cart-item-addons">Добавки: ' + escapeHtml(names.join(", ")) + '</div>';
      }

      return (
        '<div class="cart-item">' +
          '<div class="cart-item-top">' +
            '<div>' +
              '<div class="cart-item-name">' + escapeHtml(item.name) + '</div>' +
              '<div class="cart-item-unit">' + formatPrice(unitPrice) + ' за порцию</div>' +
              addonsHtml +
            '</div>' +
            '<div class="cart-item-sum">' + formatPrice(lineSum) + '</div>' +
          '</div>' +
          '<div class="cart-item-bottom">' +
            '<div class="cart-item-controls">' +
              '<button type="button" data-cart-decrease="' + escapeHtml(key) + '" aria-label="Уменьшить количество: ' + escapeHtml(item.name) + '">−</button>' +
              '<span aria-label="Количество">' + line.qty + '</span>' +
              '<button type="button" data-cart-increase="' + escapeHtml(key) + '" aria-label="Увеличить количество: ' + escapeHtml(item.name) + '">+</button>' +
            '</div>' +
            '<button class="cart-item-remove" type="button" data-cart-remove="' + escapeHtml(key) + '" aria-label="Удалить из корзины: ' + escapeHtml(item.name) + (line.addons.length ? " с выбранными добавками" : "") + '">Удалить</button>' +
          '</div>' +
        '</div>'
      );
    }).join("");
  }

  function setOrderStatus(text, kind) {
    orderStatus.textContent = text || "";
    orderStatus.className = "order-status" + (kind ? " is-" + kind : "");
  }

  function openCart() {
    lastFocusedElement = document.activeElement;
    renderCart();
    setOrderStatus("", null);
    backdrop.hidden = false;
    drawer.setAttribute("aria-hidden", "false");
    document.body.classList.add("cart-open");
    requestAnimationFrame(function () {
      drawer.classList.add("is-open");
      drawer.querySelector(".cart-header [data-close-cart]").focus();
    });
  }

  function closeCart() {
    drawer.classList.remove("is-open");
    drawer.setAttribute("aria-hidden", "true");
    backdrop.hidden = true;
    document.body.classList.remove("cart-open");
    setOrderStatus("", null);
    if (lastFocusedElement && lastFocusedElement.focus) {
      lastFocusedElement.focus();
    }
  }

  function getMethod() {
    for (var i = 0; i < methodInputs.length; i++) {
      if (methodInputs[i].checked) return methodInputs[i].value;
    }
    return "pickup";
  }

  function updateMethodUI() {
    var method = getMethod();
    Array.prototype.forEach.call(document.querySelectorAll(".method-option"), function (label) {
      var radio = label.querySelector('input[name="delivery-method"]');
      label.classList.toggle("is-checked", Boolean(radio && radio.checked));
    });
    var isDelivery = method === "delivery";
    addressWrap.hidden = !isDelivery;
    addressInput.required = isDelivery;
    pickupNote.hidden = isDelivery;
    if (!isDelivery) addressInput.classList.remove("is-invalid");
  }

  function validateCheckout() {
    nameInput.classList.remove("is-invalid");
    addressInput.classList.remove("is-invalid");

    if (getTotals().count === 0) {
      setOrderStatus("Корзина пуста. Сначала добавьте блюда из меню.", "error");
      return false;
    }

    var name = nameInput.value.trim();
    if (!name) {
      nameInput.classList.add("is-invalid");
      setOrderStatus("Пожалуйста, укажите ваше имя.", "error");
      nameInput.focus();
      return false;
    }

    if (getMethod() === "delivery" && !addressInput.value.trim()) {
      addressInput.classList.add("is-invalid");
      setOrderStatus("Укажите адрес для доставки.", "error");
      addressInput.focus();
      return false;
    }

    return true;
  }

  function buildOrderText() {
    var lines = ["Заказ Mazburger:"];
    Object.keys(cart).forEach(function (key) {
      var line = cart[key];
      var item = itemIndex[line.itemId];
      if (!item) return;
      var unitPrice = getUnitPrice(line.itemId, line.addons);
      var title = item.name;
      if (line.addons.length) {
        var names = line.addons.map(function (addonId) {
          return addonIndex[addonId] ? addonIndex[addonId].name : addonId;
        });
        title += " (добавки: " + names.join(", ") + ")";
      }
      lines.push("— " + title + " × " + line.qty + " = " + formatPrice(unitPrice * line.qty));
    });

    var method = getMethod();
    var comment = commentField.value.trim();
    lines.push("Итого: " + formatPrice(getTotals().total));
    lines.push("Имя: " + nameInput.value.trim());
    lines.push("Способ получения: " + (method === "delivery" ? "Доставка" : "Самовывоз"));
    if (method === "delivery") {
      lines.push("Адрес: " + addressInput.value.trim());
    } else {
      lines.push("Адрес самовывоза: г. Назрань, ул. Муталиева 122");
    }
    if (comment) lines.push("Комментарий: " + comment);
    return lines.join("\n");
  }

  function orderViaTelegram() {
    if (!validateCheckout()) return;
    var url = "https://t.me/merzdug?text=" + encodeURIComponent(buildOrderText());
    window.open(url, "_blank");
    setOrderStatus('Нажмите "Отправить" в Telegram', "info");
  }

  function copyOrder() {
    if (!validateCheckout()) return;
    var text = buildOrderText();

    function onSuccess() {
      setOrderStatus("Заказ скопирован — вставьте его в чат в Telegram.", "info");
      showToast("Заказ скопирован");
    }

    function fallbackCopy() {
      var area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      var ok = false;
      try {
        ok = document.execCommand("copy");
      } catch (error) {
        ok = false;
      }
      document.body.removeChild(area);
      if (ok) {
        onSuccess();
      } else {
        setOrderStatus("Не удалось скопировать автоматически. Проверьте доступ к буферу обмена.", "error");
      }
    }

    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(onSuccess).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
  }

  function updateOpenStatus() {
    var el = document.getElementById("open-status");
    var now = new Date();
    var hour = now.getHours();
    if (hour >= 9 && hour < 22) {
      el.textContent = "Сейчас открыто · до 22:00";
      el.className = "open-status is-open";
    } else {
      el.textContent = "Сейчас закрыто · откроемся в 9:00";
      el.className = "open-status is-closed";
    }
  }

  tabsContainer.addEventListener("click", function (event) {
    var tab = event.target.closest("[data-category-id]");
    if (tab) selectCategory(tab.getAttribute("data-category-id"));
  });

  document.addEventListener("change", function (event) {
    var input = event.target.closest("[data-addon-input]");
    if (!input) return;
    var itemId = input.getAttribute("data-addon-item");
    var addonId = input.getAttribute("data-addon-input");
    if (!itemHasAddons[itemId] || !addonIndex[addonId]) return;

    var current = selectedAddons[itemId] || [];
    if (input.checked) {
      if (current.indexOf(addonId) === -1) current.push(addonId);
    } else {
      current = current.filter(function (id) { return id !== addonId; });
    }
    selectedAddons[itemId] = current;
    refreshAddonUI(itemId);
  });

  document.addEventListener("click", function (event) {
    var addButton = event.target.closest("[data-add]");
    var increaseButton = event.target.closest("[data-cart-increase]");
    var decreaseButton = event.target.closest("[data-cart-decrease]");
    var removeButton = event.target.closest("[data-cart-remove]");
    var addonsToggle = event.target.closest("[data-toggle-addons]");
    var openButton = event.target.closest("[data-open-cart]");
    var closeButton = event.target.closest("[data-close-cart]");
    var goMenuButton = event.target.closest("[data-go-menu]");

    if (addButton) addItemWithSelectedAddons(addButton.getAttribute("data-add"));
    if (increaseButton) changeLineQuantity(increaseButton.getAttribute("data-cart-increase"), 1);
    if (decreaseButton) changeLineQuantity(decreaseButton.getAttribute("data-cart-decrease"), -1);
    if (removeButton) removeLine(removeButton.getAttribute("data-cart-remove"));

    if (addonsToggle) {
      var itemId = addonsToggle.getAttribute("data-toggle-addons");
      var panel = document.getElementById("addons-" + itemId);
      if (panel) {
        var expanded = addonsToggle.getAttribute("aria-expanded") === "true";
        addonsToggle.setAttribute("aria-expanded", String(!expanded));
        panel.hidden = expanded;
      }
    }

    if (openButton) openCart();
    if (closeButton) closeCart();
    if (goMenuButton) {
      closeCart();
      document.getElementById("menu").scrollIntoView({ behavior: "smooth" });
    }

    var startOrderLink = event.target.closest("[data-start-order]");
    if (startOrderLink) {
      var currentTab = tabsContainer.querySelector('[aria-selected="true"]');
      if (currentTab) currentTab.focus({ preventScroll: true });
    }
  });

  bindTabKeyboard();
  document.getElementById("order-telegram").addEventListener("click", orderViaTelegram);
  document.getElementById("copy-order").addEventListener("click", copyOrder);
  document.getElementById("clear-cart").addEventListener("click", function () {
    cart = {};
    saveCart();
    renderCart();
    setOrderStatus("Корзина очищена. Добавьте блюда из меню, чтобы оформить заказ.", null);
    showToast("Корзина очищена");
  });

  methodInputs.forEach(function (input) {
    input.addEventListener("change", function () {
      updateMethodUI();
      setOrderStatus("", null);
    });
  });

  [nameInput, addressInput, commentField].forEach(function (input) {
    input.addEventListener("input", function () {
      input.classList.remove("is-invalid");
      setOrderStatus("", null);
    });
  });

  updateMethodUI();

  document.addEventListener("keydown", function (event) {
    if (!drawer.classList.contains("is-open")) return;
    if (event.key === "Escape") {
      closeCart();
      return;
    }
    if (event.key === "Tab") {
      var focusable = drawer.querySelectorAll('button:not([disabled]), input:not([disabled]), textarea, a[href]');
      var enabled = Array.prototype.filter.call(focusable, function (el) {
        return el.offsetParent !== null;
      });
      if (!enabled.length) return;
      var first = enabled[0];
      var last = enabled[enabled.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  renderTabs();
  renderCart();
  updateOpenStatus();
  renderExtraDynamicBits();
  setupReveals();
})();
