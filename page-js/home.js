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
        bookUnsubscribe: null,
        groupUnsubscribe: null,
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
            INVALID_DATABASE: "数据格式异常，请勿清除数据，应先检查存储内容。",
            GROUP_NAME_REQUIRED: "分组名称不能为空。",
            GROUP_NAME_TOO_LONG: "分组名称不能超过 50 个字符。",
            GROUP_NAME_DUPLICATE: "已经存在同名分组，请换一个名称。",
            GROUP_STORAGE_UNAVAILABLE: "分组存储不可用。",
            GROUP_STORAGE_FULL: "浏览器存储空间不足，无法保存分组。",
            GROUP_INVALID_DATABASE: "分组数据格式异常，请先检查存储内容。"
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
    function normalizeArray(value, type) {
        if (Array.isArray(value)) {
            return value;
        }
        if (
            value &&
            typeof value === "object" &&
            Array.isArray(value[type])
        ) {
            return value[type];
        }
        return [];
    }
    function getTimestamp(item) {
        if (!item || typeof item !== "object") {
            return 0;
        }
        const value = item.updatedAt || item.createdAt;
        if (!value) {
            return 0;
        }
        const timestamp = new Date(value).getTime();
        return Number.isNaN(timestamp) ? 0 : timestamp;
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
    const actionMenu = document.createElement("div");
    actionMenu.className = "home-action-menu";
    actionMenu.id = "home-action-menu";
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
            <span class="home-action-menu__icon" aria-hidden="true">✎</span>
            <span>改名</span>
        </button>
        <button
            class="home-action-menu__item home-action-menu__item--danger"
            type="button"
            role="menuitem"
            data-action="delete"
        >
            <span class="home-action-menu__icon" aria-hidden="true">🗑</span>
            <span>删除</span>
        </button>
    `;
    document.body.appendChild(actionMenu);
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
    }
    function positionActionMenu(trigger) {
        const margin = 8;
        const gap = 6;
        const rect = trigger.getBoundingClientRect();
        actionMenu.hidden = false;
        actionMenu.style.position = "fixed";
        actionMenu.style.left = "0px";
        actionMenu.style.top = "0px";
        const menuRect = actionMenu.getBoundingClientRect();
        const width = menuRect.width || 144;
        const height = menuRect.height || 96;
        let left = rect.right - width;
        let top = rect.bottom + gap;
        left = Math.max(
            margin,
            Math.min(
                left,
                window.innerWidth - width - margin
            )
        );
        if (top + height > window.innerHeight - margin) {
            top = rect.top - height - gap;
        }
        top = Math.max(
            margin,
            Math.min(
                top,
                window.innerHeight - height - margin
            )
        );
        actionMenu.style.left = left + "px";
        actionMenu.style.top = top + "px";
    }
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
        positionActionMenu(trigger);
    }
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
       十一、操作菜单事件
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
       十二、创建统一卡片标识
    ================================================== */
    function setCardIdentity(card, type, id) {
        const stringId = String(id);
        card.dataset.itemType = type;
        card.dataset.itemId = stringId;
        card.dataset.orderKey = type + ":" + stringId;
    }
    /* ==================================================
       十三、创建书籍卡片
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
       十四、创建分组卡片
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
        cover.setAttribute("aria-hidden", "true");
        const name = document.createElement("h3");
        name.className = "home-group-card__name";
        name.textContent = groupName;
        card.appendChild(cover);
        card.appendChild(name);
        if (groupId !== null) {
            card.appendChild(
                createMenuButton("group", groupId, groupName)
            );
        }
        return card;
    }
    /* ==================================================
       十五、读取书籍数据
    ================================================== */
    async function readBooks() {
        const storage = window.WritingStorage;
        if (
            !storage ||
            typeof storage.getBooks !== "function"
        ) {
            return {
                ok: false,
                data: [],
                error: new Error("WritingStorage.getBooks 不可用。")
            };
        }
        try {
            const result = await Promise.resolve(
                storage.getBooks()
            );
            return {
                ok: true,
                data: normalizeArray(result, "books").filter(isValidBook),
                error: null
            };
        } catch (error) {
            console.error(
                "[WritingHome] 读取书籍失败。",
                error
            );
            return {
                ok: false,
                data: [],
                error: error
            };
        }
    }
    /* ==================================================
       十六、读取分组数据
    ================================================== */
    async function readGroups() {
        const storage = getGroupsStorage();
        if (
            !storage ||
            typeof storage.getGroups !== "function"
        ) {
            return {
                ok: false,
                data: [],
                error: new Error("分组存储接口不可用。")
            };
        }
        try {
            const result = await Promise.resolve(
                storage.getGroups()
            );
            return {
                ok: true,
                data: normalizeArray(result, "groups").filter(isValidGroup),
                error: null
            };
        } catch (error) {
            console.error(
                "[WritingHome] 读取分组失败。",
                error
            );
            return {
                ok: false,
                data: [],
                error: error
            };
        }
    }
    /* ==================================================
       十七、空书架状态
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
       十八、更新布局模式
    ================================================== */
    function refreshLayout() {
        if (
            window.WritingHomeGrid &&
            typeof window.WritingHomeGrid.refresh === "function"
        ) {
            try {
                window.WritingHomeGrid.refresh();
            } catch (error) {
                console.warn(
                    "[WritingHome] 网格模式刷新失败。",
                    error
                );
            }
        }
        if (
            window.WritingHomeList &&
            typeof window.WritingHomeList.refresh === "function"
        ) {
            try {
                window.WritingHomeList.refresh();
            } catch (error) {
                console.warn(
                    "[WritingHome] 列表模式刷新失败。",
                    error
                );
            }
        }
    }
    /* ==================================================
       十九、统一渲染书架
    ================================================== */
    async function renderShelf() {
        if (!elements.shelfList) {
            console.error(
                "[WritingHome] 找不到 #shelf-list。"
            );
            return;
        }
        const currentRequestId = ++STATE.requestId;
        STATE.rendering = true;
        try {
            const results = await Promise.all([
                readBooks(),
                readGroups()
            ]);
            if (currentRequestId !== STATE.requestId) {
                return;
            }
            const bookResult = results[0];
            const groupResult = results[1];
            /*
             * 读取失败时保留现有页面。
             * 不把读取错误当成真正的空书架。
             */
            if (!bookResult.ok || !groupResult.ok) {
                console.error(
                    "[WritingHome] 书架数据读取不完整，保留原有显示。",
                    {
                        booksError: bookResult.error,
                        groupsError: groupResult.error
                    }
                );
                return;
            }
            const books = bookResult.data;
            const groups = groupResult.data;
            STATE.books = books;
            STATE.groups = groups;
            /*
             * 将书籍和分组合并。
             * 按更新时间从新到旧排列。
             */
            const items = [];
            groups.forEach(function (group, index) {
                items.push({
                    type: "group",
                    data: group,
                    index: index,
                    timestamp: getTimestamp(group)
                });
            });
            books.forEach(function (book, index) {
                items.push({
                    type: "book",
                    data: book,
                    index: index,
                    timestamp: getTimestamp(book)
                });
            });
            items.sort(function (a, b) {
                return b.timestamp - a.timestamp;
            });
            const fragment = document.createDocumentFragment();
            items.forEach(function (item) {
                try {
                    let card;
                    if (item.type === "group") {
                        card = createGroupCard(
                            item.data,
                            item.index
                        );
                    } else {
                        card = createBookCard(item.data);
                    }
                    fragment.appendChild(card);
                } catch (error) {
                    console.error(
                        "[WritingHome] 创建卡片失败。",
                        item,
                        error
                    );
                }
            });
            if (currentRequestId !== STATE.requestId) {
                return;
            }
            elements.shelfList.replaceChildren(fragment);
            const actualCardCount =
                elements.shelfList.querySelectorAll(
                    ".shelf-card, .home-group-card"
                ).length;
            updateEmptyState(actualCardCount);
            refreshLayout();
            console.info("[WritingHome] 书架渲染完成。", {
                books: books.length,
                groups: groups.length,
                cards: actualCardCount
            });
        } catch (error) {
            console.error(
                "[WritingHome] 书架渲染发生异常。",
                error
            );
        } finally {
            if (currentRequestId === STATE.requestId) {
                STATE.rendering = false;
            }
        }
    }
    /* ==================================================
       二十、独立分组渲染接口
    ================================================== */
    function renderGroups() {
        scheduleRender();
    }
    /* ==================================================
       二十一、书籍数据变化监听
    ================================================== */
    function registerBookListener() {
        if (STATE.bookListenerRegistered) {
            return;
        }
        const storage = window.WritingStorage;
        if (
            storage &&
            typeof storage.onChange === "function"
        ) {
            try {
                const unsubscribe = storage.onChange(function () {
                    scheduleRender();
                });
                if (typeof unsubscribe === "function") {
                    STATE.bookUnsubscribe = unsubscribe;
                }
                STATE.bookListenerRegistered = true;
                console.info(
                    "[WritingHome] 书籍数据监听已注册。"
                );
            } catch (error) {
                console.warn(
                    "[WritingHome] 书籍数据监听注册失败。",
                    error
                );
            }
        }
    }
    /* ==================================================
       二十二、分组数据变化监听
    ================================================== */
    function registerGroupListener() {
        if (STATE.groupListenerRegistered) {
            return;
        }
        const storage = getGroupsStorage();
        if (
            storage &&
            typeof storage.onChange === "function"
        ) {
            try {
                const unsubscribe = storage.onChange(function () {
                    scheduleRender();
                });
                if (typeof unsubscribe === "function") {
                    STATE.groupUnsubscribe = unsubscribe;
                }
                STATE.groupListenerRegistered = true;
                console.info(
                    "[WritingHome] 分组数据监听已注册。"
                );
            } catch (error) {
                console.warn(
                    "[WritingHome] 分组数据监听注册失败。",
                    error
                );
            }
        } else if (
            window.WritingStorage &&
            typeof window.WritingStorage.onGroupsChange === "function"
        ) {
            try {
                const unsubscribe =
                    window.WritingStorage.onGroupsChange(function () {
                        scheduleRender();
                    });
                if (typeof unsubscribe === "function") {
                    STATE.groupUnsubscribe = unsubscribe;
                }
                STATE.groupListenerRegistered = true;
            } catch (error) {
                console.warn(
                    "[WritingHome] 备用分组监听注册失败。",
                    error
                );
            }
        }
    }
    /* ==================================================
       二十三、补充事件监听
    ================================================== */
    /*
     * 兼容两套存储模块发出的不同事件。
     * scheduleRender 会合并短时间内的重复刷新。
     */
    window.addEventListener(
        "writing-storage-change",
        scheduleRender
    );
    window.addEventListener(
        "writing-groups-change",
        scheduleRender
    );
    /*
     * 兼容其他页面直接修改 LocalStorage。
     */
    window.addEventListener("storage", function (event) {
        if (!event || !event.key) {
            return;
        }
        const relevantKeys = [
            "writing-software-books",
            "writing-software-groups",
            "writing-software-book-covers"
        ];
        if (relevantKeys.includes(event.key)) {
            scheduleRender();
        }
    });
    /* ==================================================
       二十四、初始化监听
    ================================================== */
    function initializeListeners() {
        registerBookListener();
        registerGroupListener();
    }
    /*
     * 存储模块可能稍后才加载。
     * 在初始化和页面加载时再次检查。
     */
    initializeListeners();
    window.addEventListener(
        "load",
        function () {
            initializeListeners();
            scheduleRender();
        },
        { once: true }
    );
    /*
     * 有限次数检查存储接口。
     * 不使用无限定时器。
     */
    let listenerRetryCount = 0;
    const listenerRetryTimer = window.setInterval(
        function () {
            listenerRetryCount++;
            initializeListeners();
            if (
                (
                    STATE.bookListenerRegistered &&
                    STATE.groupListenerRegistered
                ) ||
                listenerRetryCount >= 10
            ) {
                window.clearInterval(listenerRetryTimer);
            }
        },
        200
    );
    /* ==================================================
       二十五、公开首页接口
    ================================================== */
    window.WritingHome = {
        render: renderShelf,
        renderShelf: renderShelf,
        renderGroups: renderGroups,
        refresh: scheduleRender,
        openBook: openBook,
        closeActionMenu: closeActionMenu,
        getBooks: function () {
            return STATE.books.slice();
        },
        getGroups: function () {
            return STATE.groups.slice();
        },
        getState: function () {
            return {
                initialized: STATE.initialized,
                rendering: STATE.rendering,
                booksCount: STATE.books.length,
                groupsCount: STATE.groups.length
            };
        }
    };
    /* ==================================================
       二十六、初始化首页
    ================================================== */
    function initialize() {
        if (STATE.initialized) {
            return;
        }
        STATE.initialized = true;
        console.info("[WritingHome] 首页初始化开始。");
        scheduleRender();
    }
    initialize();
})();
