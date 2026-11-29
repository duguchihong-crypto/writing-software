/* ======================================================
   写作软件 · 首页统一书架
   文件：page-js/home.js

   功能：
   1. 书籍与分组统一显示
   2. 书籍与分组混合排列
   3. 书籍独立打开、改名、删除
   4. 分组独立改名、删除
   5. 全局浮动操作菜单
   6. 兼容网格模式与列表模式
   7. 兼容同步和异步存储
   8. 监听本地存储变化及跨页面同步
   9. 保留书籍封面和旧版封面读取
   10. 根据实际卡片数量判断空书架
   11. 保留 WritingHome 公开接口
   12. 不修改或清除原有数据
   13. 分组独立读取与容错
   14. 分组卡片 DOM 诊断
   15. 自动恢复已保存的混合排序
   16. 防止连续刷新造成旧请求覆盖新内容
   17. 保证渲染状态正确恢复
   18. 书籍菜单增加移至分组
   19. 分组菜单保持独立
   20. 黑金风格 SVG 操作菜单
   21. 菜单始终从按钮下方弹出
====================================================== */

(function () {
    "use strict";

    /* ==================================================
       一、重复初始化保护
    ================================================== */

    if (window.WritingHome) {
        console.warn("[WritingHome] 已初始化，跳过重复执行。");
        return;
    }

    /* ==================================================
       二、页面元素
    ================================================== */

    const elements = {
        emptyState: document.getElementById("empty-state"),
        shelfContent: document.getElementById("shelf-content"),
        shelfList: document.getElementById("shelf-list"),
        shelfCount: document.getElementById("shelf-count")
    };

    const STATE = {
        renderScheduled: false,
        rendering: false,
        requestId: 0,

        activeMenuContext: null,
        activeMenuTrigger: null,

        bookListenerRegistered: false,
        groupListenerRegistered: false,

        initialized: false,

        books: [],
        groups: []
    };

    /* ==================================================
       三、通用工具
    ================================================== */

    function escapeHTML(value) {
        const text = String(value == null ? "" : value);

        if (
            window.WritingComponents &&
            typeof window.WritingComponents.escapeHTML === "function"
        ) {
            return window.WritingComponents.escapeHTML(text);
        }

        return text
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function formatWordCount(count) {
        const number = Number(count) || 0;

        if (
            window.WritingComponents &&
            typeof window.WritingComponents.formatWordCount === "function"
        ) {
            return window.WritingComponents.formatWordCount(number);
        }

        return number.toLocaleString("zh-CN") + " 字";
    }

    function formatDate(dateValue) {
        if (
            window.WritingComponents &&
            typeof window.WritingComponents.formatRelativeTime === "function"
        ) {
            return window.WritingComponents.formatRelativeTime(dateValue);
        }

        if (!dateValue) {
            return "尚未编辑";
        }

        const date = new Date(dateValue);

        if (Number.isNaN(date.getTime())) {
            return "尚未编辑";
        }

        return date.toLocaleDateString("zh-CN", {
            year: "numeric",
            month: "2-digit",
            day: "2-digit"
        });
    }

    function showMessage(message) {
        window.alert(String(message || ""));
    }

    function getStorageErrorMessage(error, fallback) {
        if (!error) {
            return fallback;
        }

        const messages = {
            TITLE_REQUIRED: "书名不能为空。",
            INVALID_COVER: "封面格式不正确，请重新选择图片。",
            STORAGE_FULL: "浏览器存储空间不足，请更换较小的封面图片后重试。",
            STORAGE_UNAVAILABLE: "浏览器存储不可用，请检查浏览器设置。",
            STORAGE_WRITE_FAILED: "保存失败，请检查浏览器存储空间后重试。",
            INVALID_DATABASE: "数据格式异常，请勿清除数据，应先检查存储内容。"
        };

        if (error.code && messages[error.code]) {
            return messages[error.code];
        }

        if (error.message && messages[error.message]) {
            return messages[error.message];
        }

        if (
            typeof error.message === "string" &&
            error.message.trim()
        ) {
            return error.message;
        }

        return fallback;
    }

    function isValidBook(book) {
        return Boolean(
            book &&
            typeof book === "object" &&
            !Array.isArray(book) &&
            book.id !== undefined &&
            book.id !== null &&
            String(book.id).trim() !== ""
        );
    }

    function isValidGroup(group) {
        return Boolean(
            group &&
            typeof group === "object" &&
            !Array.isArray(group)
        );
    }

    function getGroupId(group) {
        if (!group || typeof group !== "object") {
            return null;
        }

        const possibleIds = [
            group.id,
            group.groupId,
            group.uuid
        ];

        for (const id of possibleIds) {
            if (
                id !== undefined &&
                id !== null &&
                String(id).trim() !== ""
            ) {
                return id;
            }
        }

        return null;
    }

    function getGroupName(group) {
        if (!group || typeof group !== "object") {
            return "未命名分组";
        }

        const names = [
            group.name,
            group.title,
            group.groupName
        ];

        for (const name of names) {
            if (
                typeof name === "string" &&
                name.trim()
            ) {
                return name.trim();
            }
        }

        return "未命名分组";
    }

    function normalizeArray(value) {
        if (Array.isArray(value)) {
            return value;
        }

        if (
            value &&
            typeof value === "object" &&
            Array.isArray(value.books)
        ) {
            return value.books;
        }

        if (
            value &&
            typeof value === "object" &&
            Array.isArray(value.groups)
        ) {
            return value.groups;
        }

        return [];
    }

    /* ==================================================
       四、统一刷新调度
    ================================================== */

    function scheduleRender() {
        if (STATE.renderScheduled) {
            return;
        }

        STATE.renderScheduled = true;

        const schedule =
            window.requestAnimationFrame ||
            function (callback) {
                return window.setTimeout(callback, 0);
            };

        schedule(function () {
            STATE.renderScheduled = false;

            renderShelf();
        });
    }

    /* ==================================================
       五、书籍数据
    ================================================== */

    function getBookTitle(book) {
        const title =
            book && typeof book.title === "string"
                ? book.title.trim()
                : "";

        return title || "未命名书籍";
    }

    function getBookDescription(book) {
        const description =
            book && typeof book.description === "string"
                ? book.description.trim()
                : "";

        return description || "尚未添加简介";
    }

    function getBookCover(book) {
        if (
            book &&
            typeof book.cover === "string" &&
            book.cover.startsWith("data:image/")
        ) {
            return book.cover;
        }

        try {
            const legacyData = localStorage.getItem(
                "writing-software-book-covers"
            );

            if (legacyData && book && book.id != null) {
                const covers = JSON.parse(legacyData);

                const entry = covers
                    ? covers[book.id]
                    : null;

                if (
                    entry &&
                    typeof entry.data === "string" &&
                    entry.data.startsWith("data:image/")
                ) {
                    return entry.data;
                }

                if (
                    typeof entry === "string" &&
                    entry.startsWith("data:image/")
                ) {
                    return entry;
                }
            }

        } catch (error) {
            console.warn(
                "[WritingHome] 读取旧版封面失败。",
                error
            );
        }

        return "";
    }

    function createDefaultCover() {
        return `
            <div
                class="shelf-card__cover shelf-card__cover--default"
                aria-label="默认封面"
                role="img"
            ></div>
        `;
    }

    function createCoverHTML(book) {
        const title = getBookTitle(book);
        const cover = getBookCover(book);

        if (!cover) {
            return createDefaultCover();
        }

        return `
            <div class="shelf-card__cover">
                <img
                    class="shelf-card__cover-image"
                    src="${escapeHTML(cover)}"
                    alt="${escapeHTML(title)}的封面"
                    loading="lazy"
                >
            </div>
        `;
    }

    /* ==================================================
       六、打开书籍
    ================================================== */

    function openBook(bookId) {
        if (
            bookId === undefined ||
            bookId === null ||
            String(bookId).trim() === ""
        ) {
            showMessage("无法打开书籍：书籍编号无效。");
            return;
        }

        if (
            window.WritingNavigation &&
            typeof window.WritingNavigation.goEditor === "function"
        ) {
            window.WritingNavigation.goEditor(bookId);
            return;
        }

        const url = new URL(
            "./novel-page/book.html",
            window.location.href
        );

        url.searchParams.set("id", String(bookId));

        window.location.href = url.href;
    }

    /* ==================================================
       七、全局浮动操作菜单
    ================================================== */

    /* ---------- 7.1 菜单专用样式 ---------- */

    function injectActionMenuStyles() {
        if (document.getElementById("home-action-menu-styles")) {
            return;
        }

        const style = document.createElement("style");

        style.id = "home-action-menu-styles";

        style.textContent = `
            .home-action-menu {
                position: fixed;
                z-index: 99999;
                display: block;
                box-sizing: border-box;
                width: 164px;
                max-width: calc(100vw - 16px);
                max-height: calc(100vh - 16px);
                overflow-x: hidden;
                overflow-y: auto;
                overscroll-behavior: contain;

                margin: 0;
                padding: 6px;

                color: #D6B15E;
                background: #171717;
                border: 1px solid #A88638;
                border-radius: 8px;

                box-shadow:
                    0 8px 24px rgba(0, 0, 0, 0.35),
                    0 2px 6px rgba(0, 0, 0, 0.2);

                font-family: inherit;
                -webkit-tap-highlight-color: transparent;
            }

            .home-action-menu[hidden] {
                display: none !important;
            }

            .home-action-menu__item {
                display: flex;
                align-items: center;
                gap: 10px;

                box-sizing: border-box;
                width: 100%;
                min-height: 42px;

                margin: 0;
                padding: 9px 11px;

                color: #D6B15E;
                background: transparent;
                border: 0;
                border-radius: 6px;

                font-family: inherit;
                font-size: 14px;
                line-height: 1.5;
                text-align: left;

                cursor: pointer;
                transition:
                    background-color 0.15s ease,
                    color 0.15s ease;
            }

            .home-action-menu__item:hover {
                color: #F2D477;
                background: rgba(214, 177, 94, 0.12);
            }

            .home-action-menu__item:active {
                color: #F2D477;
                background: rgba(214, 177, 94, 0.2);
            }

            .home-action-menu__item:focus-visible {
                outline: 1px solid #F2D477;
                outline-offset: -2px;
            }

            .home-action-menu__icon {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                flex: 0 0 18px;

                width: 18px;
                height: 18px;

                color: #D6B15E;
            }

            .home-action-menu__icon svg {
                display: block;
                width: 17px;
                height: 17px;
                fill: none;
                stroke: currentColor;
                stroke-width: 1.7;
                stroke-linecap: round;
                stroke-linejoin: round;
            }

            .home-action-menu__item:hover .home-action-menu__icon {
                color: #F2D477;
            }

            .home-action-menu__item--danger {
                color: #D6B15E;
            }

            .home-action-menu__item--danger:hover {
                color: #F2D477;
                background: rgba(214, 177, 94, 0.12);
            }

            .home-action-menu__divider {
                height: 1px;
                margin: 5px 4px;
                background: rgba(168, 134, 56, 0.4);
            }

            .home-action-menu__heading {
                padding: 8px 10px 6px;
                color: #A88638;
                font-size: 12px;
                line-height: 1.5;
            }

            .home-action-menu__back {
                display: flex;
                align-items: center;
                gap: 8px;

                width: 100%;
                min-height: 36px;

                padding: 7px 10px;

                color: #A88638;
                background: transparent;
                border: 0;
                border-radius: 6px;

                font-family: inherit;
                font-size: 13px;
                text-align: left;
                cursor: pointer;
            }

            .home-action-menu__back:hover {
                color: #F2D477;
                background: rgba(214, 177, 94, 0.12);
            }

            .home-action-menu__empty {
                padding: 12px 10px;
                color: #A88638;
                font-size: 13px;
                line-height: 1.6;
            }

            @media (max-width: 600px) {
                .home-action-menu {
                    width: 164px;
                    max-width: calc(100vw - 16px);
                }

                .home-action-menu__item {
                    min-height: 44px;
                }
            }
        `;

        document.head.appendChild(style);
    }

    injectActionMenuStyles();

    /* ---------- 7.2 SVG 图标 ---------- */

    const MENU_ICONS = {
        rename: `
            <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 20h9"></path>
                <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"></path>
            </svg>
        `,

        move: `
            <svg viewBox="0 0 24 24" aria-hidden="true">
                <rect x="3" y="4" width="13" height="16" rx="2"></rect>
                <path d="M10 9h9"></path>
                <path d="m16 6 3 3-3 3"></path>
                <path d="M10 15h9"></path>
            </svg>
        `,

        delete: `
            <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M3 6h18"></path>
                <path d="M8 6V4h8v2"></path>
                <path d="m19 6-1 14H6L5 6"></path>
                <path d="M10 11v5"></path>
                <path d="M14 11v5"></path>
            </svg>
        `,

        back: `
            <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="m15 18-6-6 6-6"></path>
            </svg>
        `,

        folder: `
            <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"></path>
            </svg>
        `
    };

    function createMenuItem(action, label, icon, extraClass) {
        const button = document.createElement("button");

        button.className =
            "home-action-menu__item" +
            (extraClass ? " " + extraClass : "");

        button.type = "button";
        button.setAttribute("role", "menuitem");
        button.dataset.action = action;

        button.innerHTML = `
            <span class="home-action-menu__icon">
                ${MENU_ICONS[icon] || ""}
            </span>
            <span>${escapeHTML(label)}</span>
        `;

        return button;
    }

    /* ---------- 7.3 创建菜单 ---------- */

    const actionMenu = document.createElement("div");

    actionMenu.className = "home-action-menu";
    actionMenu.id = "home-action-menu";

    actionMenu.setAttribute("role", "menu");
    actionMenu.setAttribute("aria-label", "项目操作");

    actionMenu.hidden = true;

    document.body.appendChild(actionMenu);

    function renderMainActionMenu(context) {
        actionMenu.replaceChildren();

        actionMenu.setAttribute("aria-label", "项目操作");

        actionMenu.appendChild(
            createMenuItem(
                "rename",
                "改名",
                "rename"
            )
        );

        if (context.type === "book") {
            actionMenu.appendChild(
                createMenuItem(
                    "move",
                    "移至分组",
                    "move"
                )
            );
        }

        actionMenu.appendChild(
            createMenuItem(
                "delete",
                "删除",
                "delete",
                "home-action-menu__item--danger"
            )
        );
    }

    /* ---------- 7.4 关闭菜单 ---------- */

    function closeActionMenu() {
        actionMenu.hidden = true;

        if (STATE.activeMenuTrigger) {
            STATE.activeMenuTrigger.setAttribute(
                "aria-expanded",
                "false"
            );
        }

        STATE.activeMenuContext = null;
        STATE.activeMenuTrigger = null;

        actionMenu.style.maxHeight = "";
        actionMenu.style.overflowY = "";
    }

    /* ---------- 7.5 菜单定位 ---------- */

    function positionActionMenu(trigger) {
        const margin = 8;
        const gap = 6;

        const rect = trigger.getBoundingClientRect();

        actionMenu.hidden = false;

        actionMenu.style.position = "fixed";
        actionMenu.style.left = "0px";
        actionMenu.style.top = "0px";

        actionMenu.style.maxHeight = "none";
        actionMenu.style.overflowY = "auto";

        const menuRect = actionMenu.getBoundingClientRect();

        const width = menuRect.width || 164;

        // 菜单始终从触发按钮下方弹出。
        const top = rect.bottom + gap;

        // 计算按钮下方剩余空间。
        const availableHeight = Math.max(
            40,
            window.innerHeight - top - margin
        );

        actionMenu.style.maxHeight =
            availableHeight + "px";

        actionMenu.style.overflowY = "auto";

        // 菜单右侧与按钮右侧对齐。
        let left = rect.right - width;

        left = Math.max(
            margin,
            Math.min(
                left,
                window.innerWidth - width - margin
            )
        );

        actionMenu.style.left = left + "px";
        actionMenu.style.top = top + "px";
    }

    /* ---------- 7.6 打开菜单 ---------- */

    function openActionMenu(trigger, context) {
        if (
            STATE.activeMenuTrigger === trigger &&
            !actionMenu.hidden
        ) {
            closeActionMenu();
            return;
        }

        if (STATE.activeMenuTrigger) {
            STATE.activeMenuTrigger.setAttribute(
                "aria-expanded",
                "false"
            );
        }

        STATE.activeMenuTrigger = trigger;

        STATE.activeMenuContext = {
            type: context.type,
            id: context.id,
            title: context.title || ""
        };

        renderMainActionMenu(STATE.activeMenuContext);

        trigger.setAttribute("aria-expanded", "true");

        positionActionMenu(trigger);
    }

    /* ---------- 7.7 创建卡片操作按钮 ---------- */

    function createMenuButton(type, id, title) {
        const button = document.createElement("button");

        button.className =
            type === "book"
                ? "shelf-card__menu-button"
                : "home-group-card__menu-button";

        button.type = "button";
        button.textContent = "⋯";

        button.setAttribute("aria-label", "更多操作");
        button.setAttribute("aria-haspopup", "menu");
        button.setAttribute("aria-expanded", "false");

        button.dataset.itemType = type;
        button.dataset.itemId = String(id);
        button.dataset.itemTitle = title || "";

        button.addEventListener("click", function (event) {
            event.preventDefault();
            event.stopPropagation();

            openActionMenu(button, {
                type: type,
                id: id,
                title: title || ""
            });
        });

        return button;
    }

    /* ==================================================
       八、书籍改名与删除
    ================================================== */

    function renameBook(bookId, oldTitle) {
        const storage = window.WritingStorage;

        if (
            !storage ||
            typeof storage.updateBook !== "function"
        ) {
            showMessage("书籍存储功能不可用，无法修改书名。");
            return;
        }

        const input = window.prompt(
            "请输入新的书名：",
            oldTitle
        );

        if (input === null) {
            return;
        }

        const newTitle = input.trim();

        if (!newTitle) {
            showMessage("书名不能为空。");
            return;
        }

        try {
            Promise.resolve(
                storage.updateBook(bookId, {
                    title: newTitle
                })
            )
                .then(function (updatedBook) {
                    if (!updatedBook) {
                        showMessage("修改失败，找不到这本书。");
                        return;
                    }

                    scheduleRender();
                })
                .catch(function (error) {
                    console.error(
                        "[WritingHome] 修改书名失败。",
                        error
                    );

                    showMessage(
                        getStorageErrorMessage(
                            error,
                            "修改书名失败，请稍后重试。"
                        )
                    );
                });

        } catch (error) {
            console.error(
                "[WritingHome] 修改书名失败。",
                error
            );

            showMessage(
                getStorageErrorMessage(
                    error,
                    "修改书名失败，请稍后重试。"
                )
            );
        }
    }

    function deleteBook(bookId, title) {
        const storage = window.WritingStorage;

        if (
            !storage ||
            typeof storage.deleteBook !== "function"
        ) {
            showMessage("书籍存储功能不可用，无法删除书籍。");
            return;
        }

        const confirmed = window.confirm(
            "确定要删除《" + title + "》吗？\n\n" +
            "此操作会删除这本书的数据，不能通过首页撤销。"
        );

        if (!confirmed) {
            return;
        }

        try {
            Promise.resolve(storage.deleteBook(bookId))
                .then(function (deleted) {
                    if (!deleted) {
                        showMessage("删除失败，找不到这本书。");
                        return;
                    }

                    closeActionMenu();
                    scheduleRender();
                })
                .catch(function (error) {
                    console.error(
                        "[WritingHome] 删除书籍失败。",
                        error
                    );

                    showMessage(
                        getStorageErrorMessage(
                            error,
                            "删除书籍失败，请稍后重试。"
                        )
                    );
                });

        } catch (error) {
            console.error(
                "[WritingHome] 删除书籍失败。",
                error
            );

            showMessage(
                getStorageErrorMessage(
                    error,
                    "删除书籍失败，请稍后重试。"
                )
            );
        }
    }

    /* ==================================================
       九、分组存储接口
    ================================================== */

    function getGroupsStorage() {
        if (
            window.WritingGroupsStorage &&
            typeof window.WritingGroupsStorage.getGroups === "function"
        ) {
            return window.WritingGroupsStorage;
        }

        if (
            window.WritingStorage &&
            typeof window.WritingStorage.getGroups === "function"
        ) {
            return window.WritingStorage;
        }

        return null;
    }

    /* ==================================================
       十、分组改名与删除
    ================================================== */

    function renameGroup(groupId, oldName) {
        const storage = getGroupsStorage();

        if (
            !storage ||
            typeof storage.updateGroup !== "function"
        ) {
            showMessage("分组存储功能不可用，无法修改分组名称。");
            return;
        }

        const input = window.prompt(
            "请输入新的分组名称：",
            oldName
        );

        if (input === null) {
            return;
        }

        const newName = input.trim();

        if (!newName) {
            showMessage("分组名称不能为空。");
            return;
        }

        if (newName.length > 50) {
            showMessage("分组名称不能超过 50 个字符。");
            return;
        }

        try {
            Promise.resolve(
                storage.updateGroup(groupId, {
                    name: newName
                })
            )
                .then(function (updatedGroup) {
                    if (!updatedGroup) {
                        showMessage(
                            "修改分组名称失败，请检查分组是否存在。"
                        );
                        return;
                    }

                    scheduleRender();
                })
                .catch(function (error) {
                    console.error(
                        "[WritingHome] 修改分组名称失败。",
                        error
                    );

                    showMessage(
                        getStorageErrorMessage(
                            error,
                            "修改分组名称失败，请稍后重试。"
                        )
                    );
                });

        } catch (error) {
            console.error(
                "[WritingHome] 修改分组名称失败。",
                error
            );

            showMessage(
                getStorageErrorMessage(
                    error,
                    "修改分组名称失败，请稍后重试。"
                )
            );
        }
    }

    function deleteGroup(groupId, name) {
        const storage = getGroupsStorage();

        if (
            !storage ||
            typeof storage.deleteGroup !== "function"
        ) {
            showMessage("分组存储功能不可用，无法删除分组。");
            return;
        }

        const confirmed = window.confirm(
            "确定要删除分组「" + name + "」吗？\n\n" +
            "只会删除这个分组，不会删除书籍。"
        );

        if (!confirmed) {
            return;
        }

        try {
            Promise.resolve(storage.deleteGroup(groupId))
                .then(function (deleted) {
                    if (!deleted) {
                        showMessage(
                            "删除分组失败，可能该分组已经不存在。"
                        );
                        return;
                    }

                    closeActionMenu();
                    scheduleRender();
                })
                .catch(function (error) {
                    console.error(
                        "[WritingHome] 删除分组失败。",
                        error
                    );

                    showMessage(
                        getStorageErrorMessage(
                            error,
                            "删除分组失败，请稍后重试。"
                        )
                    );
                });

        } catch (error) {
            console.error(
                "[WritingHome] 删除分组失败。",
                error
            );

            showMessage(
                getStorageErrorMessage(
                    error,
                    "删除分组失败，请稍后重试。"
                )
            );
        }
    }

    /* ==================================================
       十一、书籍移至分组
    ================================================== */

    function showMoveGroupMenu(bookId) {
        const storage = getGroupsStorage();

        if (
            !storage ||
            typeof storage.getGroups !== "function"
        ) {
            showMessage("分组存储功能不可用，无法移动书籍。");
            return;
        }

        if (
            typeof storage.moveBookToGroup !== "function"
        ) {
            showMessage("当前存储接口不支持移动书籍。");
            return;
        }

        Promise.resolve(storage.getGroups())
            .then(function (result) {
                const groups = normalizeArray(result)
                    .filter(isValidGroup);

                if (!groups.length) {
                    closeActionMenu();

                    showMessage(
                        "目前还没有分组。\n\n请先创建分组，再移动书籍。"
                    );

                    return;
                }

                // 查询书籍当前所属分组。
                let currentGroupId = null;

                if (typeof storage.getBookGroup === "function") {
                    currentGroupId = storage.getBookGroup(bookId);
                }

                if (
                    currentGroupId &&
                    typeof currentGroupId === "object"
                ) {
                    currentGroupId = getGroupId(currentGroupId);
                }

                const availableGroups = groups.filter(function (group) {
                    const id = getGroupId(group);

                    return (
                        id !== null &&
                        String(id) !== String(currentGroupId)
                    );
                });

                if (!availableGroups.length) {
                    closeActionMenu();

                    showMessage(
                        "这本书已经属于当前唯一的分组，没有其他可移动的目标分组。"
                    );

                    return;
                }

                renderMoveGroupMenu(availableGroups);

                // 子菜单仍然位于原来的按钮下方。
                if (STATE.activeMenuTrigger) {
                    positionActionMenu(STATE.activeMenuTrigger);
                }
            })
            .catch(function (error) {
                console.error(
                    "[WritingHome] 读取可移动分组失败。",
                    error
                );

                closeActionMenu();

                showMessage(
                    getStorageErrorMessage(
                        error,
                        "读取分组失败，请稍后重试。"
                    )
                );
            });
    }

    function renderMoveGroupMenu(groups) {
        actionMenu.replaceChildren();

        actionMenu.setAttribute(
            "aria-label",
            "选择目标分组"
        );

        const backButton = document.createElement("button");

        backButton.type = "button";
        backButton.className = "home-action-menu__back";

        backButton.innerHTML = `
            <span class="home-action-menu__icon">
                ${MENU_ICONS.back}
            </span>
            <span>返回</span>
        `;

        backButton.addEventListener("click", function () {
            if (STATE.activeMenuContext) {
                renderMainActionMenu(STATE.activeMenuContext);

                if (STATE.activeMenuTrigger) {
                    positionActionMenu(STATE.activeMenuTrigger);
                }
            }
        });

        actionMenu.appendChild(backButton);

        const divider = document.createElement("div");

        divider.className = "home-action-menu__divider";

        actionMenu.appendChild(divider);

        const heading = document.createElement("div");

        heading.className = "home-action-menu__heading";
        heading.textContent = "选择目标分组";

        actionMenu.appendChild(heading);

        groups.forEach(function (group) {
            const groupId = getGroupId(group);
            const groupName = getGroupName(group);

            const button = document.createElement("button");

            button.type = "button";
            button.className = "home-action-menu__item";

            button.dataset.action = "select-group";
            button.dataset.groupId = String(groupId);

            button.innerHTML = `
                <span class="home-action-menu__icon">
                    ${MENU_ICONS.folder}
                </span>
                <span>${escapeHTML(groupName)}</span>
            `;

            actionMenu.appendChild(button);
        });
    }

    function moveBookToGroup(bookId, groupId) {
        const storage = getGroupsStorage();

        if (
            !storage ||
            typeof storage.moveBookToGroup !== "function"
        ) {
            showMessage("当前存储接口不支持移动书籍。");
            return;
        }

        // 确认目标分组。
        const targetGroup = STATE.groups.find(function (group) {
            return String(getGroupId(group)) === String(groupId);
        });

        const targetName = targetGroup
            ? getGroupName(targetGroup)
            : "目标分组";

        try {
            Promise.resolve(
                storage.moveBookToGroup(groupId, bookId)
            )
                .then(function (result) {
                    if (!result) {
                        showMessage(
                            "移动失败，请检查书籍和分组是否存在。"
                        );
                        return;
                    }

                    closeActionMenu();

                    showMessage(
                        "已将书籍移动至「" + targetName + "」。"
                    );

                    scheduleRender();
                })
                .catch(function (error) {
                    console.error(
                        "[WritingHome] 移动书籍失败。",
                        error
                    );

                    showMessage(
                        getStorageErrorMessage(
                            error,
                            "移动书籍失败，请稍后重试。"
                        )
                    );
                });

        } catch (error) {
            console.error(
                "[WritingHome] 移动书籍失败。",
                error
            );

            showMessage(
                getStorageErrorMessage(
                    error,
                    "移动书籍失败，请稍后重试。"
                )
            );
        }
    }

    /* ==================================================
       十二、操作菜单事件
    ================================================== */

    actionMenu.addEventListener("click", function (event) {
        const button = event.target.closest(
            "button[data-action]"
        );

        if (!button || !STATE.activeMenuContext) {
            return;
        }

        event.preventDefault();
        event.stopPropagation();

        const context = STATE.activeMenuContext;
        const action = button.dataset.action;

        if (action === "select-group") {
            const groupId = button.dataset.groupId;

            if (context.type !== "book") {
                return;
            }

            moveBookToGroup(context.id, groupId);
            return;
        }

        if (action === "move") {
            if (context.type === "book") {
                showMoveGroupMenu(context.id);
            }

            return;
        }

        closeActionMenu();

        if (context.type === "book") {
            if (action === "rename") {
                renameBook(context.id, context.title);

            } else if (action === "delete") {
                deleteBook(context.id, context.title);
            }

            return;
        }

        if (context.type === "group") {
            if (action === "rename") {
                renameGroup(context.id, context.title);

            } else if (action === "delete") {
                deleteGroup(context.id, context.title);
            }
        }
    });

    document.addEventListener("click", function (event) {
        if (actionMenu.hidden) {
            return;
        }

        if (actionMenu.contains(event.target)) {
            return;
        }

        if (
            STATE.activeMenuTrigger &&
            STATE.activeMenuTrigger.contains(event.target)
        ) {
            return;
        }

        closeActionMenu();
    });

    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !actionMenu.hidden) {
            closeActionMenu();
        }
    });

    window.addEventListener(
        "scroll",
        function () {
            if (!actionMenu.hidden) {
                closeActionMenu();
            }
        },
        true
    );

    window.addEventListener("resize", function () {
        if (!actionMenu.hidden) {
            closeActionMenu();
        }
    });

    /* ==================================================
       十三、创建统一卡片标识
    ================================================== */

    function setCardIdentity(card, type, id) {
        const stringId = String(id);

        card.dataset.itemType = type;
        card.dataset.itemId = stringId;
        card.dataset.orderKey = type + ":" + stringId;
    }

    /* ==================================================
       十四、创建书籍卡片
    ================================================== */

    function createBookCard(book) {
        const card = document.createElement("article");

        card.className = "shelf-card";

        setCardIdentity(card, "book", book.id);

        card.dataset.bookId = String(book.id);

        const title = getBookTitle(book);
        const description = getBookDescription(book);
        const wordCount = formatWordCount(book.wordCount);
        const updatedAt = formatDate(book.updatedAt);

        card.innerHTML = `
            <button
                class="shelf-card__open"
                type="button"
                aria-label="打开《${escapeHTML(title)}》"
            >
                ${createCoverHTML(book)}

                <div class="shelf-card__body">
                    <h3 class="shelf-card__title">
                        ${escapeHTML(title)}
                    </h3>

                    <p class="shelf-card__description">
                        ${escapeHTML(description)}
                    </p>

                    <div class="shelf-card__meta">
                        <span class="shelf-card__word-count">
                            ${escapeHTML(wordCount)}
                        </span>

                        <span class="shelf-card__updated-at">
                            ${escapeHTML(updatedAt)}
                        </span>
                    </div>
                </div>
            </button>
        `;

        const openButton = card.querySelector(
            ".shelf-card__open"
        );

        openButton.addEventListener("click", function () {
            openBook(book.id);
        });

        card.appendChild(
            createMenuButton("book", book.id, title)
        );

        const coverImage = card.querySelector(
            ".shelf-card__cover-image"
        );

        if (coverImage) {
            coverImage.addEventListener("error", function () {
                const coverContainer = coverImage.closest(
                    ".shelf-card__cover"
                );

                if (coverContainer) {
                    coverContainer.outerHTML = createDefaultCover();
                }
            });
        }

        return card;
    }

    /* ==================================================
       十五、创建分组卡片
       
       1. 操作按钮位于封面内部。
       2. 封面成为按钮的定位参照。
       3. 分组名称位于封面外部。
       4. 分组操作菜单独立。
    ================================================== */

    function createGroupCard(group, index) {
        const card = document.createElement("article");

        card.className = "home-group-card";

        const groupName = getGroupName(group);
        const groupId = getGroupId(group);

        if (groupId !== null) {
            setCardIdentity(card, "group", groupId);

            card.dataset.groupId = String(groupId);

        } else {
            card.dataset.itemType = "group";
            card.dataset.itemId = "temporary-" + index;
            card.dataset.orderKey = "group:temporary-" + index;

            card.dataset.groupId = "";
            card.dataset.invalidId = "true";

            console.warn(
                "[WritingHome] 分组缺少有效 ID。",
                group
            );
        }

        const cover = document.createElement("div");

        cover.className = "home-group-card__cover";

        cover.setAttribute("aria-label", groupName);

        const name = document.createElement("h3");

        name.className = "home-group-card__name";
        name.textContent = groupName;

        if (groupId !== null) {
            const menuButton = createMenuButton(
                "group",
                groupId,
                groupName
            );

            menuButton.setAttribute(
                "aria-label",
                "分组更多操作"
            );

            menuButton.setAttribute(
                "title",
                "更多操作"
            );

            cover.appendChild(menuButton);
        }

        card.appendChild(cover);
        card.appendChild(name);

        return card;
    }

    /* ==================================================
       十六、读取书籍数据
    ================================================== */

    async function readBooks() {
        const storage = window.WritingStorage;

        if (
            !storage ||
            typeof storage.getBooks !== "function"
        ) {
            console.error(
                "[WritingHome] WritingStorage.getBooks 不可用。"
            );

            return [];
        }

        try {
            const result = await Promise.resolve(
                storage.getBooks()
            );

            const books = normalizeArray(result);

            return books.filter(isValidBook);

        } catch (error) {
            console.error(
                "[WritingHome] 读取书籍失败。",
                error
            );

            return [];
        }
    }

    /* ==================================================
       十七、读取分组数据
    ================================================== */

    async function readGroups() {
        const storage = getGroupsStorage();

        if (
            !storage ||
            typeof storage.getGroups !== "function"
        ) {
            console.warn(
                "[WritingHome] 分组存储接口不可用。"
            );

            return [];
        }

        try {
            const result = await Promise.resolve(
                storage.getGroups()
            );

            const groups = normalizeArray(result);

            return groups.filter(isValidGroup);

        } catch (error) {
            console.error(
                "[Writing
