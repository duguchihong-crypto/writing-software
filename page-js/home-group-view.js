/* =========================================================
   分组内部视图模块
   文件：page-js/home-group-view.js

   功能：
   1. 点击分组卡片进入分组内部
   2. 只显示当前分组中的小说
   3. 显示返回书架按钮
   4. 显示分组名称和小说数量
   5. 支持网格和列表模式
   6. 监听分组和书籍数据变化
   7. 当前分组被删除时自动返回书架

   说明：
   - 不创建新 HTML 页面
   - 不修改原始书籍数据
   - 不修改分组数据
   - 不负责书籍与分组的关联
   ========================================================= */

(function () {
    "use strict";

    if (window.WritingHomeGroupView) {
        return;
    }

    /* =====================================================
       一、状态
    ===================================================== */

    const STATE = {
        initialized: false,
        active: false,
        groupId: null,
        groupName: "",
        navigation: null
    };

    const SELECTORS = {
        shelfSection: "#shelf-content",
        shelfList: "#shelf-list",
        groupCard: ".home-group-card"
    };

    /* =====================================================
       二、基础工具
    ===================================================== */

    function getElement(selector) {
        return document.querySelector(selector);
    }

    function getGroupsStorage() {
        return window.WritingGroupsStorage ||
            window.WritingStorage ||
            null;
    }

    function getStorage() {
        return window.WritingStorage || null;
    }

    function getGroupId(group) {
        if (!group) return "";

        return String(
            group.id ||
            group.groupId ||
            group.uuid ||
            ""
        );
    }

    function getGroupName(group) {
        if (!group) {
            return "未命名分组";
        }

        return String(
            group.name ||
            group.title ||
            group.groupName ||
            "未命名分组"
        );
    }

    /* =====================================================
       三、读取分组
    ===================================================== */

    function getGroups() {
        const storage = getGroupsStorage();

        if (!storage ||
            typeof storage.getGroups !== "function") {
            return [];
        }

        try {
            const result = storage.getGroups();

            if (Array.isArray(result)) {
                return result;
            }

            if (result && Array.isArray(result.groups)) {
                return result.groups;
            }
        } catch (error) {
            console.error(
                "[HomeGroupView] 读取分组失败：",
                error
            );
        }

        return [];
    }

    function findGroup(groupId) {
        return getGroups().find(function (group) {
            return getGroupId(group) === String(groupId);
        }) || null;
    }

    /* =====================================================
       四、读取组内小说
    ===================================================== */

    function getGroupBooks(groupId) {
        const groupsStorage = getGroupsStorage();

        if (
            groupsStorage &&
            typeof groupsStorage.getGroupBooks === "function"
        ) {
            try {
                const result = groupsStorage.getGroupBooks(
                    String(groupId)
                );

                if (Array.isArray(result)) {
                    return result;
                }

                if (result && Array.isArray(result.books)) {
                    return result.books;
                }
            } catch (error) {
                console.error(
                    "[HomeGroupView] 读取组内小说失败：",
                    error
                );
            }
        }

        // 备用读取方式
        const storage = getStorage();

        if (!storage) return [];

        const group = findGroup(groupId);

        if (!group || !Array.isArray(group.bookIds)) {
            return [];
        }

        if (typeof storage.getBooks !== "function") {
            return [];
        }

        try {
            const books = storage.getBooks();

            const bookIds = new Set(
                group.bookIds.map(String)
            );

            return books.filter(function (book) {
                return book &&
                    bookIds.has(String(book.id));
            });
        } catch (error) {
            console.error(
                "[HomeGroupView] 备用读取失败：",
                error
            );

            return [];
        }
    }

    /* =====================================================
       五、创建顶部导航
    ===================================================== */

    function createNavigation() {
        const navigation = document.createElement("div");

        navigation.id = "home-group-view-navigation";

        navigation.className = "home-group-view-navigation";

        navigation.innerHTML = `
            <button
                type="button"
                class="home-group-view-back"
                data-group-view-back
            >
                <span>‹</span>
                <span>返回书架</span>
            </button>

            <div class="home-group-view-information">

                <h2
                    class="home-group-view-title"
                    data-group-view-title
                ></h2>

                <span
                    class="home-group-view-count"
                    data-group-view-count
                ></span>

            </div>
        `;

        Object.assign(navigation.style, {
            display: "flex",
            alignItems: "center",
            gap: "16px",
            flexWrap: "wrap",
            padding: "16px 0",
            marginBottom: "12px"
        });

        const button = navigation.querySelector(
            "[data-group-view-back]"
        );

        Object.assign(button.style, {
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            padding: "9px 14px",
            border: "1px solid #9d2929",
            borderRadius: "8px",
            background: "#ffffff",
            color: "#9d2929",
            fontSize: "14px",
            cursor: "pointer"
        });

        const information = navigation.querySelector(
            ".home-group-view-information"
        );

        Object.assign(information.style, {
            display: "flex",
            alignItems: "center",
            gap: "10px",
            flexWrap: "wrap"
        });

        const title = navigation.querySelector(
            "[data-group-view-title]"
        );

        Object.assign(title.style, {
            margin: "0",
            fontSize: "20px",
            fontWeight: "700",
            color: "#29231d"
        });

        const count = navigation.querySelector(
            "[data-group-view-count]"
        );

        Object.assign(count.style, {
            fontSize: "13px",
            color: "#888888"
        });

        button.addEventListener("click", backToShelf);

        STATE.navigation = navigation;

        return navigation;
    }

    function mountNavigation() {
        const shelfSection = getElement(
            SELECTORS.shelfSection
        );

        if (!shelfSection) return false;

        if (!STATE.navigation) {
            createNavigation();
        }

        if (STATE.navigation.parentNode !== shelfSection) {
            shelfSection.insertBefore(
                STATE.navigation,
                shelfSection.firstChild
            );
        }

        return true;
    }

    /* =====================================================
       六、切换视图
    ===================================================== */

    function showGroupView() {
        const shelfSection = getElement(
            SELECTORS.shelfSection
        );

        const emptyState = getElement("#empty-state");

        if (emptyState) {
            emptyState.hidden = true;
        }

        if (shelfSection) {
            shelfSection.hidden = false;
        }

        document.documentElement.classList.add(
            "home-group-view-active"
        );
    }

    function showShelfView() {
        STATE.active = false;
        STATE.groupId = null;
        STATE.groupName = "";

        document.documentElement.classList.remove(
            "home-group-view-active"
        );

        if (STATE.navigation) {
            STATE.navigation.remove();
        }

        STATE.navigation = null;

        if (
            window.WritingHome &&
            typeof window.WritingHome.render === "function"
        ) {
            window.WritingHome.render();
        }
    }

    /* =====================================================
       七、更新顶部信息
    ===================================================== */

    function updateNavigation(group, books) {
        mountNavigation();

        if (!STATE.navigation) return;

        const title = STATE.navigation.querySelector(
            "[data-group-view-title]"
        );

        const count = STATE.navigation.querySelector(
            "[data-group-view-count]"
        );

        title.textContent = getGroupName(group);

        count.textContent = books.length + " 本小说";
    }

    /* =====================================================
       八、组内空状态
    ===================================================== */

    function showEmptyState(groupName) {
        const shelfList = getElement(
            SELECTORS.shelfList
        );

        if (!shelfList) return;

        const empty = document.createElement("div");

        empty.className = "home-group-view-empty";

        empty.innerHTML = `
            <div style="
                font-size:17px;
                font-weight:600;
                margin-bottom:8px;
            ">
                此分组尚无小说
            </div>

            <div style="
                font-size:13px;
                color:#888;
            ">
                返回书架，将已有小说加入「${escapeHTML(groupName)}」。
            </div>
        `;

        Object.assign(empty.style, {
            gridColumn: "1 / -1",
            width: "100%",
            padding: "50px 16px",
            textAlign: "center",
            boxSizing: "border-box"
        });

        shelfList.appendChild(empty);
    }

    function escapeHTML(value) {
        return String(value == null ? "" : value)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    /* =====================================================
       九、渲染组内小说
    ===================================================== */

    function renderGroupBooks() {
        if (!STATE.active || !STATE.groupId) {
            return;
        }

        const shelfList = getElement(
            SELECTORS.shelfList
        );

        if (!shelfList) return;

        const group = findGroup(STATE.groupId);

        // 当前分组不存在，返回书架
        if (!group) {
            backToShelf();
            return;
        }

        const books = getGroupBooks(STATE.groupId);

        STATE.groupName = getGroupName(group);

        updateNavigation(group, books);

        shelfList.replaceChildren();

        const home = window.WritingHome;

        if (
            home &&
            typeof home.createBookCard === "function"
        ) {
            books.forEach(function (book) {
                const card = home.createBookCard(
                    Object.assign({}, book, {
                        groupId: STATE.groupId
                    })
                );

                if (card) {
                    shelfList.appendChild(card);
                }
            });
        }

        if (books.length === 0) {
            showEmptyState(getGroupName(group));
        }

        if (window.WritingHomeGrid &&
            typeof window.WritingHomeGrid.refresh === "function") {
            window.WritingHomeGrid.refresh();
        }

        if (window.WritingHomeList &&
            typeof window.WritingHomeList.refresh === "function") {
            window.WritingHomeList.refresh();
        }

        document.dispatchEvent(
            new CustomEvent("writing-home-group-view-changed", {
                detail: {
                    active: true,
                    groupId: STATE.groupId,
                    groupName: STATE.groupName,
                    bookCount: books.length
                }
            })
        );
    }

    /* =====================================================
       十、进入分组
    ===================================================== */

    function open(groupId) {
        if (groupId == null || String(groupId) === "") {
            return false;
        }

        const group = findGroup(groupId);

        if (!group) {
            console.warn(
                "[HomeGroupView] 找不到分组：",
                groupId
            );

            return false;
        }

        STATE.active = true;

        STATE.groupId = String(groupId);

        STATE.groupName = getGroupName(group);

        showGroupView();

        renderGroupBooks();

        return true;
    }

    /* =====================================================
       十一、返回书架
    ===================================================== */

    function backToShelf() {
        showShelfView();

        document.dispatchEvent(
            new CustomEvent("writing-home-group-view-changed", {
                detail: {
                    active: false,
                    groupId: null,
                    groupName: "",
                    bookCount: 0
                }
            })
        );
    }

    /* =====================================================
       十二、监听分组卡片点击
    ===================================================== */

    function bindGroupClick() {
        const shelfList = getElement(
            SELECTORS.shelfList
        );

        if (!shelfList) return;

        shelfList.addEventListener("click", function (event) {
            // 不拦截菜单按钮
            if (event.target.closest("button")) {
                return;
            }

            const card = event.target.closest(
                SELECTORS.groupCard
            );

            if (!card || !shelfList.contains(card)) {
                return;
            }

            const groupId =
                card.dataset.groupId ||
                card.dataset.itemId;

            if (!groupId) {
                return;
            }

            open(groupId);
        });
    }

    /* =====================================================
       十三、监听数据变化
    ===================================================== */

    function bindStorageEvents() {
        window.addEventListener(
            "writing-groups-change",
            handleDataChange
        );

        window.addEventListener(
            "writing-storage-change",
            handleDataChange
        );

        window.addEventListener(
            "writing-book-change",
            handleDataChange
        );

        window.addEventListener(
            "writing-books-change",
            handleDataChange
        );
    }

    function handleDataChange() {
        if (!STATE.active || !STATE.groupId) {
            return;
        }

        const group = findGroup(STATE.groupId);

        if (!group) {
            backToShelf();
            return;
        }

        renderGroupBooks();
    }

    /* =====================================================
       十四、初始化
    ===================================================== */

    function initialize() {
        if (STATE.initialized) return;

        STATE.initialized = true;

        bindGroupClick();

        bindStorageEvents();
    }

    /* =====================================================
       十五、公开接口
    ===================================================== */

    window.WritingHomeGroupView = Object.freeze({
        open: open,

        back: backToShelf,

        backToShelf: backToShelf,

        isActive: function () {
            return STATE.active;
        },

        getCurrentGroupId: function () {
            return STATE.groupId;
        },

        getCurrentGroupName: function () {
            return STATE.groupName;
        },

        refresh: renderGroupBooks
    });

    if (document.readyState === "loading") {
        document.addEventListener(
            "DOMContentLoaded",
            initialize,
            { once: true }
        );
    } else {
        initialize();
    }

})();
