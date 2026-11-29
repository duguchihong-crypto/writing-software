/* ======================================================
   写作软件 · 首页统一书架
   文件：page-js/home.js

   功能：
   1. 书籍与分组统一显示
   2. 书籍与分组混合排列
   3. 书籍独立打开、改名、删除
   4. 分组独立改名、删除
   5. 书籍移动到其他分组
   6. 书籍移出当前分组
   7. 全局浮动操作菜单
   8. 简洁统一的 SVG 线条图标
   9. 兼容网格模式与列表模式
   10. 兼容同步和异步存储
   11. 监听本地数据变化及跨页面同步
   12. 保留书籍封面和旧版封面读取
   13. 根据实际卡片数量判断空书架
   14. 保留 WritingHome 公开接口
   15. 自动恢复已保存的混合排序
   16. 防止旧请求覆盖新内容
   17. 读取失败时保护原有页面
   18. 不修改或清除原有数据

   依赖：
   - WritingStorage
   - WritingComponents（可选）
   - WritingNavigation（可选）
   - WritingHomeGrid（可选）
   - WritingHomeList（可选）
   - WritingHomeSort（可选）
====================================================== */

(function () {
    "use strict";

    /* ==================================================
       一、重复初始化保护
    ================================================== */

    if (window.WritingHome) {
        console.warn(
            "[WritingHome] 已初始化，跳过重复执行。"
        );
        return;
    }


    /* ==================================================
       二、常量配置
    ================================================== */

    const CONFIG = {
        BOOKS_KEY: "writing-software-books",

        GROUPS_KEY: "writing-software-groups",

        LEGACY_COVERS_KEY: "writing-software-book-covers",

        ORDER_KEY: "writing-software-home-item-order",

        MENU_ID: "home-action-menu",

        MAX_GROUP_NAME_LENGTH: 50,

        MENU_MARGIN: 8,

        MENU_GAP: 6
    };


    /* ==================================================
       三、页面元素
    ================================================== */

    const elements = {
        emptyState: document.getElementById("empty-state"),

        shelfContent: document.getElementById("shelf-content"),

        shelfList: document.getElementById("shelf-list"),

        shelfCount: document.getElementById("shelf-count")
    };


    /* ==================================================
       四、运行状态
    ================================================== */

    const STATE = {
        initialized: false,

        rendering: false,

        renderScheduled: false,

        renderRequestId: 0,

        activeMenuContext: null,

        activeMenuTrigger: null,

        unsubscribeStorage: null,

        books: [],

        groups: []
    };


    /* ==================================================
       五、SVG 图标
    ================================================== */

    const ICONS = {
        rename: `
            <svg
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
            >
                <path
                    d="M12 20H21"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linecap="round"
                />

                <path
                    d="M16.5 3.5
                       A2.12 2.12 0 0 1 19.5 6.5
                       L8 18
                       L4 19
                       L5 15
                       Z"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                />
            </svg>
        `,

        delete: `
            <svg
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
            >
                <path
                    d="M4 7H20"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linecap="round"
                />

                <path
                    d="M10 11V17"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linecap="round"
                />

                <path
                    d="M14 11V17"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linecap="round"
                />

                <path
                    d="M5.5 7L6.5 20H17.5L18.5 7"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linejoin="round"
                />

                <path
                    d="M9 7V4H15V7"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linejoin="round"
                />
            </svg>
        `,

        move: `
            <svg
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
            >
                <path
                    d="M3 7.5
                       H9L11 10
                       H21
                       V19
                       H3
                       Z"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linejoin="round"
                />

                <path
                    d="M12 12V17"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linecap="round"
                />

                <path
                    d="M9.5 14.5L12 12L14.5 14.5"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                />
            </svg>
        `,

        remove: `
            <svg
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
            >
                <path
                    d="M4 7H20"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linecap="round"
                />

                <path
                    d="M6 7L7 20H17L18 7"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linejoin="round"
                />

                <path
                    d="M9 11L15 17"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linecap="round"
                />

                <path
                    d="M15 11L9 17"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linecap="round"
                />
            </svg>
        `
    };


    /* ==================================================
       六、基础工具
    ================================================== */

    function escapeHTML(value) {
        const text = String(
            value == null ? "" : value
        );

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


    function isValidId(id) {
        return (
            id !== undefined &&
            id !== null &&
            String(id).trim() !== ""
        );
    }


    function getStorageErrorMessage(error, fallback) {
        if (!error) {
            return fallback;
        }

        const messages = {
            TITLE_REQUIRED: "书名不能为空。",

            GROUP_NAME_REQUIRED: "分组名称不能为空。",

            INVALID_COVER: "封面格式不正确，请重新选择图片。",

            STORAGE_FULL:
                "浏览器存储空间不足，请更换较小的封面图片后重试。",

            STORAGE_UNAVAILABLE:
                "浏览器存储不可用，请检查浏览器设置。",

            STORAGE_WRITE_FAILED:
                "保存失败，请检查浏览器存储空间后重试。",

            INVALID_DATABASE:
                "书籍数据格式异常，请勿清除数据。",

            INVALID_GROUP_DATABASE:
                "分组数据格式异常，请勿清除数据。",

            BOOK_NOT_FOUND:
                "没有找到这本书。",

            GROUP_NOT_FOUND:
                "没有找到这个分组。",

            BOOK_ALREADY_IN_GROUP:
                "这本书已经属于其他分组。"
        };

        if (error.code && messages[error.code]) {
            return messages[error.code];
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
            isValidId(book.id)
        );
    }


    function isValidGroup(group) {
        return Boolean(
            group &&
            typeof group === "object" &&
            !Array.isArray(group) &&
            isValidId(group.id)
        );
    }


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


    function getGroupId(group) {
        return group && isValidId(group.id)
            ? group.id
            : null;
    }


    function getGroupName(group) {
        const name =
            group && typeof group.name === "string"
                ? group.name.trim()
                : "";

        return name || "未命名分组";
    }


    function normalizeArray(value, type) {
        if (Array.isArray(value)) {
            return value;
        }

        if (
            value &&
            typeof value === "object" &&
            type === "books" &&
            Array.isArray(value.books)
        ) {
            return value.books;
        }

        if (
            value &&
            typeof value === "object" &&
            type === "groups" &&
            Array.isArray(value.groups)
        ) {
            return value.groups;
        }

        throw new Error(
            "存储接口返回的数据格式不正确。"
        );
    }


    /* ==================================================
       七、书籍封面
    ================================================== */

    function getBookCover(book) {
        if (
            book &&
            typeof book.cover === "string" &&
            book.cover.startsWith("data:image/")
        ) {
            return book.cover;
        }

        /*
         * 兼容旧版封面数据库。
         * 这里只读取，不主动删除或迁移旧数据。
         */

        try {
            const rawData = localStorage.getItem(
                CONFIG.LEGACY_COVERS_KEY
            );

            if (!rawData || !book || !isValidId(book.id)) {
                return "";
            }

            const covers = JSON.parse(rawData);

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
       八、书籍导航
    ================================================== */

    function openBook(bookId) {
        if (!isValidId(bookId)) {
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
       九、存储接口
    ================================================== */

    function getBookStorage() {
        const storage = window.WritingStorage;

        if (
            !storage ||
            typeof storage.getBooks !== "function"
        ) {
            throw new Error(
                "WritingStorage.getBooks 不可用。"
            );
        }

        return storage;
    }


    function getGroupStorage() {
        const storage = window.WritingStorage;

        if (
            !storage ||
            typeof storage.getGroups !== "function"
        ) {
            throw new Error(
                "WritingStorage.getGroups 不可用。"
            );
        }

        return storage;
    }


    /* ==================================================
       十、读取书籍
    ================================================== */

    async function readBooks() {
        const storage = getBookStorage();

        const result = await Promise.resolve(
            storage.getBooks()
        );

        const books = normalizeArray(result, "books");

        return books.filter(isValidBook);
    }


    /* ==================================================
       十一、读取分组
    ================================================== */

    async function readGroups() {
        const storage = getGroupStorage();

        const result = await Promise.resolve(
            storage.getGroups()
        );

        const groups = normalizeArray(result, "groups");

        return groups.filter(isValidGroup);
    }


    /* ==================================================
       十二、卡片身份标识
    ================================================== */

    function setCardIdentity(card, type, id) {
        const stringId = String(id);

        card.dataset.itemType = type;

        card.dataset.itemId = stringId;

        card.dataset.orderKey = type + ":" + stringId;
    }


    /* ==================================================
       十三、操作菜单
    ================================================== */

    const actionMenu = document.createElement("div");

    actionMenu.id = CONFIG.MENU_ID;

    actionMenu.className = "home-action-menu";

    actionMenu.setAttribute("role", "menu");

    actionMenu.setAttribute("aria-label", "项目操作");

    actionMenu.hidden = true;

    actionMenu.innerHTML = `
        <button
            class="home-action-menu__item"
            type="button"
            role="menuitem"
            data-action="rename"
        >
            <span class="home-action-menu__icon">
                ${ICONS.rename}
            </span>

            <span>改名</span>
        </button>

        <button
            class="home-action-menu__item"
            type="button"
            role="menuitem"
            data-action="move"
        >
            <span class="home-action-menu__icon">
                ${ICONS.move}
            </span>

            <span>移动到分组</span>
        </button>

        <button
            class="home-action-menu__item"
            type="button"
            role="menuitem"
            data-action="remove"
        >
            <span class="home-action-menu__icon">
                ${ICONS.remove}
            </span>

            <span>移出当前分组</span>
        </button>

        <button
            class="home-action-menu__item home-action-menu__item--danger"
            type="button"
            role="menuitem"
            data-action="delete"
        >
            <span class="home-action-menu__icon">
                ${ICONS.delete}
            </span>

            <span>删除</span>
        </button>
    `;

    document.body.appendChild(actionMenu);


    /* ==================================================
       十四、操作菜单显示内容
    ================================================== */

    function updateActionMenu(context) {
        const moveButton = actionMenu.querySelector(
            '[data-action="move"]'
        );

        const removeButton = actionMenu.querySelector(
            '[data-action="remove"]'
        );

        if (context.type === "group") {
            moveButton.hidden = true;

            removeButton.hidden = true;

            return;
        }

        moveButton.hidden = false;

        removeButton.hidden = !context.groupId;
    }


    /* ==================================================
       十五、关闭操作菜单
    ================================================== */

    function closeActionMenu() {
        actionMenu.hidden = true;

        if (STATE.activeMenuTrigger) {
            STATE.activeMenuTrigger.setAttribute(
                "aria-expanded",
                "false"
            );
        }

        STATE.activeMenuTrigger = null;

        STATE.activeMenuContext = null;
    }


    /* ==================================================
       十六、菜单定位
    ================================================== */

    function positionActionMenu(trigger) {
        const rect = trigger.getBoundingClientRect();

        const margin = CONFIG.MENU_MARGIN;

        const gap = CONFIG.MENU_GAP;

        actionMenu.hidden = false;

        actionMenu.style.position = "fixed";

        actionMenu.style.left = "0px";

        actionMenu.style.top = "0px";

        actionMenu.style.maxHeight =
            Math.max(100, window.innerHeight - margin * 2) + "px";

        actionMenu.style.overflowY = "auto";

        const menuRect = actionMenu.getBoundingClientRect();

        const width = menuRect.width || 160;

        const height = menuRect.height || 160;

        /*
         * 水平方向：
         * 优先与按钮右侧对齐。
         */

        let left = rect.right - width;

        left = Math.max(
            margin,
            Math.min(
                left,
                window.innerWidth - width - margin
            )
        );

        /*
         * 垂直方向：
         * 始终优先放在按钮下方。
         * 空间不足时限制菜单高度并允许内部滚动。
         */

        let top = rect.bottom + gap;

        const availableHeight =
            window.innerHeight - top - margin;

        actionMenu.style.maxHeight =
            Math.max(100, availableHeight) + "px";

        /*
         * 极端情况下按钮接近屏幕底部，
         * 仍保持菜单在下方，不跳到按钮上方。
         */

        if (availableHeight < 100) {
            top = Math.max(
                margin,
                window.innerHeight - 100 - margin
            );
        }

        actionMenu.style.left = left + "px";

        actionMenu.style.top = top + "px";
    }


    /* ==================================================
       十七、打开操作菜单
    ================================================== */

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

        STATE.activeMenuContext = context;

        trigger.setAttribute("aria-expanded", "true");

        updateActionMenu(context);

        positionActionMenu(trigger);
    }


    /* ==================================================
       十八、创建操作按钮
    ================================================== */

    function createMenuButton(type, id, title, groupId) {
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

        if (groupId) {
            button.dataset.groupId = String(groupId);
        }

        button.addEventListener("click", function (event) {
            event.preventDefault();

            event.stopPropagation();

            openActionMenu(button, {
                type: type,

                id: id,

                title: title || "",

                groupId: groupId || null
            });
        });

        return button;
    }


    /* ==================================================
       十九、书籍改名
    ================================================== */

    async function renameBook(bookId, oldTitle) {
        const storage = getBookStorage();

        if (typeof storage.updateBook !== "function") {
            showMessage("书籍修改功能不可用。");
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
            const result = await Promise.resolve(
                storage.updateBook(bookId, {
                    title: newTitle
                })
            );

            if (!result) {
                showMessage("修改失败，找不到这本书。");
                return;
            }

            scheduleRender();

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


    /* ==================================================
       二十、删除书籍
    ================================================== */

    async function deleteBook(bookId, title) {
        const storage = getBookStorage();

        if (typeof storage.deleteBook !== "function") {
            showMessage("书籍删除功能不可用。");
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
            const deleted = await Promise.resolve(
                storage.deleteBook(bookId)
            );

            if (!deleted) {
                showMessage("删除失败，找不到这本书。");
                return;
            }

            closeActionMenu();

            scheduleRender();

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
       二十一、分组改名
    ================================================== */

    async function renameGroup(groupId, oldName) {
        const storage = getGroupStorage();

        if (typeof storage.updateGroup !== "function") {
            showMessage("分组修改功能不可用。");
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

        if (newName.length > CONFIG.MAX_GROUP_NAME_LENGTH) {
            showMessage(
                "分组名称不能超过 " +
                CONFIG.MAX_GROUP_NAME_LENGTH +
                " 个字符。"
            );
            return;
        }

        try {
            const result = await Promise.resolve(
                storage.updateGroup(groupId, {
                    name: newName
                })
            );

            if (!result) {
                showMessage("修改分组名称失败。");
                return;
            }

            scheduleRender();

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


    /* ==================================================
       二十二、删除分组
    ================================================== */

    async function deleteGroup(groupId, name) {
        const storage = getGroupStorage();

        if (typeof storage.deleteGroup !== "function") {
            showMessage("分组删除功能不可用。");
            return;
        }

        const confirmed = window.confirm(
            "确定要删除分组「" + name + "」吗？\n\n" +
            "只会删除这个分组，不会删除其中的书籍。"
        );

        if (!confirmed) {
            return;
        }

        try {
            const deleted = await Promise.resolve(
                storage.deleteGroup(groupId)
            );

            if (!deleted) {
                showMessage("删除分组失败，该分组可能已经不存在。");
                return;
            }

            closeActionMenu();

            scheduleRender();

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
       二十三、移动书籍到分组
    ================================================== */

    async function moveBookToGroup(bookId, bookTitle) {
        const storage = getGroupStorage();

        if (typeof storage.moveBookToGroup !== "function") {
            showMessage("书籍移动功能不可用。");
            return;
        }

        let groups;

        try {
            groups = await readGroups();

        } catch (error) {
            console.error(
                "[WritingHome] 读取分组失败。",
                error
            );

            showMessage(
                getStorageErrorMessage(
                    error,
                    "无法读取分组，请稍后重试。"
                )
            );

            return;
        }

        if (!groups.length) {
            showMessage("目前没有分组，请先创建一个分组。");
            return;
        }

        let currentGroup = null;

        try {
            if (typeof storage.getBookGroup === "function") {
                currentGroup = await Promise.resolve(
                    storage.getBookGroup(bookId)
                );
            }

        } catch (error) {
            console.warn(
                "[WritingHome] 查询当前分组失败。",
                error
            );
        }

        /*
         * 生成分组选择列表。
         */

        const availableGroups = groups.filter(function (group) {
            return !currentGroup || group.id !== currentGroup.id;
        });

        if (!availableGroups.length) {
            showMessage("这本书已经属于唯一的现有分组。");
            return;
        }

        const options = availableGroups.map(function (group, index) {
            return (
                (index + 1) +
                ". " +
                getGroupName(group)
            );
        });

        const message =
            "将《" + bookTitle + "》移动到哪个分组？\n\n" +
            options.join("\n") +
            "\n\n请输入对应数字：";

        const input = window.prompt(message);

        if (input === null) {
            return;
        }

        const selectedIndex = Number(input.trim()) - 1;

        if (
            !Number.isInteger(selectedIndex) ||
            selectedIndex < 0 ||
            selectedIndex >= availableGroups.length
        ) {
            showMessage("输入的分组编号无效。");
            return;
        }

        const targetGroup = availableGroups[selectedIndex];

        /*
         * 如果书籍已经属于其他分组，
         * 移动前必须征求用户确认。
         */

        if (currentGroup) {
            const confirmed = window.confirm(
                "《" + bookTitle + "》目前属于分组「" +
                getGroupName(currentGroup) +
                "」。\n\n确定移动到「" +
                getGroupName(targetGroup) +
                "」吗？"
            );

            if (!confirmed) {
                return;
            }
        }

        try {
            await Promise.resolve(
                storage.moveBookToGroup(
                    targetGroup.id,
                    bookId
                )
            );

            closeActionMenu();

            scheduleRender();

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
       二十四、从当前分组移出书籍
    ================================================== */

    async function removeBookFromGroup(bookId, bookTitle) {
        const storage = getGroupStorage();

        if (typeof storage.getBookGroup !== "function") {
            showMessage("无法查询书籍所属分组。");
            return;
        }

        if (typeof storage.removeBookFromGroup !== "function") {
            showMessage("移出分组功能不可用。");
            return;
        }

        try {
            const currentGroup = await Promise.resolve(
                storage.getBookGroup(bookId)
            );

            if (!currentGroup) {
                showMessage("这本书目前不属于任何分组。");
                return;
            }

            const confirmed = window.confirm(
                "确定将《" + bookTitle + "》从分组「" +
                getGroupName(currentGroup) +
                "」中移出吗？\n\n" +
                "不会删除这本书。"
            );

            if (!confirmed) {
                return;
            }

            await Promise.resolve(
                storage.removeBookFromGroup(
                    currentGroup.id,
                    bookId
                )
            );

            closeActionMenu();

            scheduleRender();

        } catch (error) {
            console.error(
                "[WritingHome] 移出分组失败。",
                error
            );

            showMessage(
                getStorageErrorMessage(
                    error,
                    "移出分组失败，请稍后重试。"
                )
            );
        }
    }


    /* ==================================================
       二十五、菜单事件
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

        closeActionMenu();

        if (context.type === "book") {
            if (action === "rename") {
                renameBook(context.id, context.title);
            }

            if (action === "move") {
                moveBookToGroup(context.id, context.title);
            }

            if (action === "remove") {
                removeBookFromGroup(
                    context.id,
                    context.title
                );
            }

            if (action === "delete") {
                deleteBook(context.id, context.title);
            }

            return;
        }

        if (context.type === "group") {
            if (action === "rename") {
                renameGroup(context.id, context.title);
            }

            if (action === "delete") {
                deleteGroup(context.id, context.title);
            }
        }
    });


    /* ==================================================
       二十六、菜单关闭事件
    ================================================== */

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
       二十七、创建书籍卡片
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
            createMenuButton(
                "book",
                book.id,
                title,
                book.groupId || null
            )
        );

        /*
         * 封面图片加载失败时，
         * 只替换当前封面，不影响整张卡片。
         */

        const coverImage = card.querySelector(
            ".shelf-card__cover-image"
        );

        if (coverImage) {
            coverImage.addEventListener("error", function () {
                const coverContainer = coverImage.closest(
                    ".shelf-card__cover"
                );

                if (coverContainer) {
                    coverContainer.outerHTML =
                        createDefaultCover();
                }
            });
        }

        return card;
    }


    /* ==================================================
       二十八、创建分组卡片
    ================================================== */

    function createGroupCard(group) {
        const card = document.createElement("article");

        card.className = "home-group-card";

        const groupId = getGroupId(group);

        const groupName = getGroupName(group);

        setCardIdentity(card, "group", groupId);

        card.dataset.groupId = String(groupId);

        /*
         * 封面
         */

        const cover = document.createElement("div");

        cover.className = "home-group-card__cover";

        cover.setAttribute("aria-label", groupName);

        /*
         * 分组名称
         */

        const name = document.createElement("h3");

        name.className = "home-group-card__name";

        name.textContent = groupName;

        /*
         * 更多操作按钮放在封面内部。
         */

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

        card.appendChild(cover);

        card.appendChild(name);

        return card;
    }


    /* ==================================================
       二十九、空书架状态
    ================================================== */

    function updateEmptyState(cardCount) {
        const hasCards = Number(cardCount) > 0;

        if (elements.emptyState) {
            elements.emptyState.hidden = hasCards;
        }

        if (elements.shelfContent) {
            elements.shelfContent.hidden = !hasCards;
        }

        if (elements.shelfCount) {
            elements.shelfCount.textContent = String(cardCount);
        }
    }


    /* ==================================================
       三十、布局刷新
    ================================================== */

    function refreshLayout() {
        const modules = [
            window.WritingHomeGrid,

            window.WritingHomeList
        ];

        modules.forEach(function (module) {
            if (
                !module ||
                typeof module.refresh !== "function"
            ) {
                return;
            }

            try {
                module.refresh();

            } catch (error) {
                console.warn(
                    "[WritingHome] 布局刷新失败。",
                    error
                );
            }
        });
    }


    /* ==================================================
       三十一、排序恢复
    ================================================== */

    function refreshSavedOrder() {
        const sorter = window.WritingHomeSort;

        if (
            !sorter ||
            typeof sorter.refresh !== "function"
        ) {
            return;
        }

        try {
            sorter.refresh();

        } catch (error) {
            console.warn(
                "[WritingHome] 恢复混合排序失败。",
                error
            );
        }
    }


    /* ==================================================
       三十二、统一渲染书架
    ================================================== */

    async function renderShelf() {
        if (!elements.shelfList) {
            console.error(
                "[WritingHome] 找不到 #shelf-list。"
            );

            return;
        }

        /*
         * 每次渲染分配唯一编号。
         * 旧请求不能覆盖新请求。
         */

        const requestId = ++STATE.renderRequestId;

        STATE.rendering = true;

        try {
            /*
             * 同时读取书籍和分组。
             *
             * 任意一个数据库读取失败，
             * 都不会把失败误判成空数组。
             */

            const results = await Promise.all([
                readBooks(),

                readGroups()
            ]);

            /*
             * 如果已经有更新的渲染请求，
             * 当前请求直接结束。
             */

            if (requestId !== STATE.renderRequestId) {
                return;
            }

            const books = results[0];

            const groups = results[1];

            /*
             * 先在内存中创建所有卡片。
             * 如果创建过程中出现严重错误，
             * 不提前清除旧书架。
             */

            const fragment = document.createDocumentFragment();

            const usedKeys = new Set();

            /*
             * 先创建分组卡片。
             */

            groups.forEach(function (group) {
                try {
                    const card = createGroupCard(group);

                    const key = card.dataset.orderKey;

                    if (usedKeys.has(key)) {
                        console.warn(
                            "[WritingHome] 检测到重复分组标识：",
                            key
                        );

                        return;
                    }

                    usedKeys.add(key);

                    fragment.appendChild(card);

                } catch (error) {
                    console.error(
                        "[WritingHome] 创建分组卡片失败。",
                        group,
                        error
                    );
                }
            });

            /*
             * 再创建书籍卡片。
             */

            books.forEach(function (book) {
                try {
                    const card = createBookCard(book);

                    const key = card.dataset.orderKey;

                    if (usedKeys.has(key)) {
                        console.warn(
                            "[WritingHome] 检测到重复书籍标识：",
                            key
                        );

                        return;
                    }

                    usedKeys.add(key);

                    fragment.appendChild(card);

                } catch (error) {
                    console.error(
                        "[WritingHome] 创建书籍卡片失败。",
                        book,
                        error
                    );
                }
            });

            /*
             * 再次检查请求编号。
             */

            if (requestId !== STATE.renderRequestId) {
                return;
            }

            /*
             * 只有成功完成数据读取后，
             * 才允许替换原有书架。
             */

            elements.shelfList.replaceChildren(fragment);

            STATE.books = books;

            STATE.groups = groups;

            /*
             * 使用真实 DOM 卡片数量判断空书架。
             */

            const actualCardCount =
                elements.shelfList.querySelectorAll(
                    ".shelf-card, .home-group-card"
                ).length;

            updateEmptyState(actualCardCount);

            /*
             * 刷新布局。
             */

            refreshLayout();

            /*
             * 恢复混合排序。
             */

            refreshSavedOrder();

            console.info(
                "[WritingHome] 书架渲染完成。",
                {
                    requestId: requestId,

                    books: books.length,

                    groups: groups.length,

                    cards: actualCardCount
                }
            );

        } catch (error) {
            /*
             * 重要：
             * 读取失败时不清空书架。
             */

            console.error(
                "[WritingHome] 书架渲染失败，已保留原有页面。",
                error
            );

            if (requestId === STATE.renderRequestId) {
                showMessage(
                    getStorageErrorMessage(
                        error,
                        "读取书架失败，原有内容已保留。请检查存储数据。"
                    )
                );
            }

        } finally {
            /*
             * 只有最新请求可以修改渲染状态。
             */

            if (requestId === STATE.renderRequestId) {
                STATE.rendering = false;
            }
        }
    }


    /* ==================================================
       三十三、刷新调度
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
       三十四、分组独立渲染接口
    ================================================== */

    function renderGroups() {
        return scheduleRender();
    }


    /* ==================================================
       三十五、存储变化监听
    ================================================== */

    function registerStorageListener() {
        const storage = window.WritingStorage;

        /*
         * WritingStorage.onChange 已经统一监听：
         * writing-storage-change
         *
         * 因此不再重复注册相同事件。
         */

        if (
            storage &&
            typeof storage.onChange === "function"
        ) {
            try {
                STATE.unsubscribeStorage = storage.onChange(
                    function () {
                        scheduleRender();
                    }
                );

            } catch (error) {
                console.error(
                    "[WritingHome] 存储变化监听注册失败。",
                    error
                );
            }
        } else {
            /*
             * 兼容没有 onChange 的旧版存储模块。
             */

            window.addEventListener(
                "writing-storage-change",
                scheduleRender
            );
        }

        /*
         * 跨标签页存储变化。
         */

        window.addEventListener("storage", function (event) {
            if (
                event.key === CONFIG.BOOKS_KEY ||

                event.key === CONFIG.GROUPS_KEY ||

                event.key === CONFIG.LEGACY_COVERS_KEY
            ) {
                scheduleRender();
            }
        });

        /*
         * 兼容旧版分组事件。
         */

        window.addEventListener(
            "writing-groups-change",
            scheduleRender
        );
    }


    /* ==================================================
       三十六、页面初始化
    ================================================== */

    function init() {
        if (STATE.initialized) {
            return;
        }

        if (!elements.shelfList) {
            console.error(
                "[WritingHome] 初始化失败：找不到 #shelf-list。"
            );

            return;
        }

        STATE.initialized = true;

        /*
         * 注册统一存储监听。
         */

        registerStorageListener();

        /*
         * 首次渲染。
         */

        renderShelf();

        console.info(
            "[WritingHome] 首页初始化完成。"
        );
    }


    /* ==================================================
       三十七、公开接口
    ================================================== */

    window.WritingHome = {
        /*
         * 刷新整个书架。
         */

        render: scheduleRender,

        /*
         * 单独请求分组刷新。
         */

        renderGroups: renderGroups,

        /*
         * 打开书籍。
         */

        openBook: openBook,

        /*
         * 关闭全局操作菜单。
         */

        closeActionMenu: closeActionMenu,

        /*
         * 获取当前内存中的书籍数据。
         */

        getBooks: function () {
            return STATE.books.slice();
        },

        /*
         * 获取当前内存中的分组数据。
         */

        getGroups: function () {
            return STATE.groups.slice();
        },

        /*
         * 获取当前渲染状态。
         */

        isRendering: function () {
            return STATE.rendering;
        }
    };


    /* ==================================================
       三十八、启动
    ================================================== */

    init();

})();
