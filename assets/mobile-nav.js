(function (window, document) {
    'use strict';

    function getCurrentPage() {
        var path = (window.location.pathname || '').split('/').pop() || 'dashboard.html';
        return path.toLowerCase();
    }

    var NAV_ITEMS = [
        {
            href: 'dashboard.html',
            label: 'Pantauan',
            icon: '<rect x="3" y="3" width="7" height="7" rx="1.5"></rect><rect x="14" y="3" width="7" height="7" rx="1.5"></rect><rect x="3" y="14" width="7" height="7" rx="1.5"></rect><rect x="14" y="14" width="7" height="7" rx="1.5"></rect>'
        },
        {
            href: 'detail.html',
            label: 'Peringatan',
            icon: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7"></path><path d="M10 20a2 2 0 0 0 4 0"></path>'
        },
        {
            href: 'kamera.html',
            label: 'Kamera',
            icon: '<rect x="3" y="6" width="13" height="12" rx="2"></rect><path d="M16 10l5-3v10l-5-3"></path>'
        },
        {
            href: 'riwayat.html',
            label: 'Riwayat',
            icon: '<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path>'
        }
    ];

    var LOGO_SVG =
        '<svg width="28" height="28" viewBox="0 0 40 40" aria-hidden="true">' +
            '<ellipse cx="20" cy="4" rx="5" ry="3" fill="#84CC16"></ellipse>' +
            '<circle cx="12" cy="14" r="6" fill="#6D3FC0"></circle>' +
            '<circle cx="20" cy="14" r="6" fill="#A78BDA"></circle>' +
            '<circle cx="28" cy="14" r="6" fill="#6D3FC0"></circle>' +
            '<circle cx="16" cy="23" r="6" fill="#A78BDA"></circle>' +
            '<circle cx="24" cy="23" r="6" fill="#6D3FC0"></circle>' +
            '<circle cx="20" cy="32" r="6" fill="#4C2A91"></circle>' +
        '</svg>';

    function initMobileShell() {
        var shell = document.querySelector('.app-shell');
        var sidebar = document.querySelector('.app-sidebar');
        if (!shell || !sidebar) return;

        var current = getCurrentPage();

        // Add close button inside sidebar header
        var brandLink = sidebar.querySelector('a.hs');
        if (brandLink && !sidebar.querySelector('.app-brand-row')) {
            var row = document.createElement('div');
            row.className = 'app-brand-row';
            brandLink.parentNode.insertBefore(row, brandLink);
            row.appendChild(brandLink);

            var closeBtn = document.createElement('button');
            closeBtn.type = 'button';
            closeBtn.className = 'app-drawer-close';
            closeBtn.setAttribute('aria-label', 'Tutup menu');
            closeBtn.innerHTML = '&times;';
            row.appendChild(closeBtn);

            closeBtn.addEventListener('click', closeDrawer);
        }

        // Inject sticky mobile header before sidebar
        if (!document.querySelector('.app-mobile-header')) {
            var header = document.createElement('header');
            header.className = 'app-mobile-header';
            header.innerHTML =
                '<div style="display:flex;align-items:center;gap:10px;min-width:0">' +
                    '<button type="button" class="app-mobile-menu-btn" aria-label="Buka menu navigasi" aria-expanded="false">' +
                        '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">' +
                            '<line x1="3" y1="6" x2="21" y2="6"></line>' +
                            '<line x1="3" y1="12" x2="21" y2="12"></line>' +
                            '<line x1="3" y1="18" x2="21" y2="18"></line>' +
                        '</svg>' +
                    '</button>' +
                    '<a href="index.html" class="app-mobile-brand">' + LOGO_SVG + '<span>GRAPE.ID</span></a>' +
                '</div>' +
                '<a href="mobile.html" class="app-mobile-badge">Mode HP</a>';
            shell.insertBefore(header, shell.firstChild);

            var menuBtn = header.querySelector('.app-mobile-menu-btn');
            menuBtn.addEventListener('click', function () {
                if (sidebar.classList.contains('open')) closeDrawer();
                else openDrawer();
            });
        }

        // Inject backdrop
        var backdrop = document.querySelector('.app-backdrop');
        if (!backdrop) {
            backdrop = document.createElement('div');
            backdrop.className = 'app-backdrop';
            shell.appendChild(backdrop);
            backdrop.addEventListener('click', closeDrawer);
        }

        // Inject fixed bottom tab navigation
        if (!document.querySelector('.app-bottom-nav')) {
            var bottomNav = document.createElement('nav');
            bottomNav.className = 'app-bottom-nav';
            bottomNav.setAttribute('aria-label', 'Navigasi cepat mobile');
            bottomNav.innerHTML = NAV_ITEMS.map(function (item) {
                var isOn = current === item.href;
                return '<a href="' + item.href + '"' + (isOn ? ' class="on" aria-current="page"' : '') + '>' +
                    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
                        item.icon +
                    '</svg>' +
                    '<span>' + item.label + '</span>' +
                '</a>';
            }).join('');
            document.body.appendChild(bottomNav);
        }

        function openDrawer() {
            sidebar.classList.add('open');
            backdrop.classList.add('open');
            document.body.style.overflow = 'hidden';
            var btn = document.querySelector('.app-mobile-menu-btn');
            if (btn) btn.setAttribute('aria-expanded', 'true');
        }

        function closeDrawer() {
            sidebar.classList.remove('open');
            backdrop.classList.remove('open');
            document.body.style.overflow = '';
            var btn = document.querySelector('.app-mobile-menu-btn');
            if (btn) btn.setAttribute('aria-expanded', 'false');
        }

        // Close drawer when tapping a link or pressing Escape
        sidebar.querySelectorAll('nav a').forEach(function (a) {
            a.addEventListener('click', closeDrawer);
        });
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && sidebar.classList.contains('open')) closeDrawer();
        });
        window.addEventListener('resize', function () {
            if (window.innerWidth > 900 && sidebar.classList.contains('open')) closeDrawer();
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initMobileShell);
    } else {
        initMobileShell();
    }
})(window, document);
