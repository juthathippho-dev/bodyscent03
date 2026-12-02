/* ==========================================================
   Body Scent — shared script (product / order / admin)
   Each section runs only if its page elements exist.
   ========================================================== */

(function () {
  'use strict';

  var ORDER_ENDPOINT =
    'https://script.google.com/macros/s/AKfycbyZ6I-T_Ujk5ZSXB-wNc6sPkddeql45TyCE_khsvYPCTUH_vlJr1bPG1tGIkFeQ5MDIlA/exec';

  var ORDERS_CSV_URL =
    'https://docs.google.com/spreadsheets/d/e/2PACX-1vQaPgqYLHtVzS5ozbLRpaojI_fm9j64j_Ns28wzEykfn1GyKfYKlPCnmw3SL5RJGOiyzd9JvDN2C8xd/pub?gid=0&single=true&output=csv';

  var MOODS = [
    { key: 'all', label: 'ทั้งหมด' },
    { key: 'fresh', label: 'Fresh' },
    { key: 'sweet', label: 'Sweet' },
    { key: 'confident', label: 'Confident' },
    { key: 'romance', label: 'Romance' }
  ];

  document.addEventListener('DOMContentLoaded', function () {
    if (document.getElementById('product-list')) initProductPage();
    if (document.getElementById('orderForm')) initOrderPage();
    if (document.querySelector('#ordersTable tbody')) initAdminPage();
  });

  /* ---------- helpers ---------- */

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function formatPrice(n) {
    return Number(n).toLocaleString('th-TH') + ' บาท';
  }

  /* ==========================================================
     1) product.html — cards + mood filter
     ========================================================== */

  function initProductPage() {
    var list = document.getElementById('product-list');
    var bar = document.getElementById('filter-bar');
    var products = [];
    var current = 'all';

    var param = new URLSearchParams(window.location.search).get('mood');
    if (param) {
      param = param.toLowerCase();
      var valid = MOODS.some(function (m) { return m.key === param; });
      if (valid) current = param;
    }

    function renderFilterBar() {
      if (!bar) return;
      bar.innerHTML = '';
      MOODS.forEach(function (m) {
        var btn = el('button', m.key === current ? 'active' : '', m.label);
        btn.type = 'button';
        btn.setAttribute('data-mood-filter', m.key);
        btn.setAttribute('aria-current', m.key === current ? 'true' : 'false');
        btn.addEventListener('click', function () {
          current = m.key;
          updateUrl();
          renderFilterBar();
          renderProducts();
        });
        bar.appendChild(btn);
      });
    }

    function updateUrl() {
      if (!window.history || !window.history.replaceState) return;
      var url = window.location.pathname + (current === 'all' ? '' : '?mood=' + current);
      window.history.replaceState(null, '', url);
    }

    function buildCard(p) {
      var card = el('article', 'product-card');
      card.setAttribute('data-mood', p.mood);

      var thumb = el('div', 'thumb');
      var img = document.createElement('img');
      img.src = p.image;
      img.alt = p.name;
      img.loading = 'lazy';
      thumb.appendChild(img);
      card.appendChild(thumb);

      if (p.size) card.appendChild(el('div', 'meta', p.size));

      card.appendChild(el('h3', '', p.name));
      card.appendChild(el('div', 'price', formatPrice(p.price)));

      var itemName = p.size ? p.name + ' ' + p.size : p.name;
      var link = el('a', 'btn btn-sm', 'สั่งซื้อ');
      link.href =
        'order.html?item=' + encodeURIComponent(itemName) +
        '&price=' + encodeURIComponent(p.price);
      card.appendChild(link);

      return card;
    }

    function renderProducts() {
      list.innerHTML = '';
      var shown = products.filter(function (p) {
        return current === 'all' || p.mood === current;
      });

      if (!shown.length) {
        list.appendChild(el('p', 'empty-state', 'ยังไม่มีสินค้าในหมวดนี้'));
        return;
      }
      shown.forEach(function (p) { list.appendChild(buildCard(p)); });
    }

    renderFilterBar();

    fetch('products.json')
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        products = data;
        renderProducts();
      })
      .catch(function (error) {
        console.error(error);
        list.innerHTML = '';
        list.appendChild(el('p', 'empty-state', 'โหลดข้อมูลสินค้าไม่สำเร็จ กรุณารีเฟรชหน้าอีกครั้ง'));
      });
  }

  /* ==========================================================
     2) order.html — prefill from URL + submit
     ========================================================== */

  function initOrderPage() {
    var form = document.getElementById('orderForm');
    var params = new URLSearchParams(window.location.search);

    var item = params.get('item');
    var price = params.get('price');

    var itemsField = document.getElementById('items');
    var totalField = document.getElementById('total');

    if (itemsField && item) itemsField.value = item;
    if (totalField && price) totalField.value = price;

    form.addEventListener('submit', function (e) {
      e.preventDefault();

      var payload = {
        customerName: document.getElementById('customerName').value,
        contact: document.getElementById('contact').value,
        items: document.getElementById('items').value,
        total: document.getElementById('total').value,
        note: document.getElementById('note').value
      };

      var submitBtn = form.querySelector('[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;

      fetch(ORDER_ENDPOINT, {
        method: 'POST',
        body: JSON.stringify(payload)
      })
        .then(function () { window.location.href = 'thankyou.html'; })
        .catch(function (error) {
          console.error(error);
          if (submitBtn) submitBtn.disabled = false;
          alert('เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง');
        });
    });
  }

  /* ==========================================================
     3) admin.html — orders from published Google Sheet CSV
     ========================================================== */

  // Own CSV parser: handles quoted fields, "" escapes,
  // commas / line breaks inside quotes, CRLF and BOM.
  function parseCSV(text) {
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);

    var rows = [];
    var row = [];
    var field = '';
    var inQuotes = false;

    for (var i = 0; i < text.length; i++) {
      var c = text[i];

      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else {
          field += c;
        }
      } else if (c === '"') {
        inQuotes = true;
      } else if (c === ',') {
        row.push(field);
        field = '';
      } else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field);
        field = '';
        rows.push(row);
        row = [];
      } else {
        field += c;
      }
    }

    if (field !== '' || row.length) {
      row.push(field);
      rows.push(row);
    }

    // drop fully empty rows
    return rows.filter(function (r) {
      return r.some(function (cell) { return cell.trim() !== ''; });
    });
  }

  function initAdminPage() {
    var tbody = document.querySelector('#ordersTable tbody');
    var COLS = 6;

    function message(text) {
      tbody.innerHTML = '';
      var tr = document.createElement('tr');
      var td = el('td', 'empty-state', text);
      td.colSpan = COLS;
      tr.appendChild(td);
      tbody.appendChild(tr);
    }

    message('กำลังโหลดข้อมูล...');

    fetch(ORDERS_CSV_URL)
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.text();
      })
      .then(function (text) {
        var rows = parseCSV(text);
        rows.shift(); // header row

        if (!rows.length) {
          message('ยังไม่มีรายการสั่งซื้อ');
          return;
        }

        // sheet appends new orders at the bottom → newest first
        rows.reverse();

        tbody.innerHTML = '';
        rows.forEach(function (r) {
          var tr = document.createElement('tr');
          for (var i = 0; i < COLS; i++) {
            tr.appendChild(el('td', '', r[i] !== undefined ? r[i] : ''));
          }
          tbody.appendChild(tr);
        });
      })
      .catch(function (error) {
        console.error(error);
        message('โหลดข้อมูลไม่สำเร็จ กรุณารีเฟรชหน้าอีกครั้ง');
      });
  }
})();
