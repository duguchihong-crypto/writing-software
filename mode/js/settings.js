/* ==================================================
   首页设置弹窗
   文件：mode/js/settings.js

   功能：
   1. 打开设置弹窗
   2. 关闭设置弹窗
   3. 点击遮罩关闭
   4. ESC 关闭
   5. 恢复之前的焦点
   6. 分发设置操作事件
================================================== */

(function () {
    "use strict";


    /* ==================================================
       获取 HTML 元素
    ================================================== */

    const settingsElement = document.getElementById(
        "home-settings"
    );

    const settingsDialog = document.getElementById(
        "home-settings-dialog"
    );

    const settingsTrigger = document.getElementById(
        "home-settings-trigger"
    );


    /* ==================================================
       检查 HTML 元素
    ================================================== */

    if (
        !settingsElement ||
        !settingsDialog ||
        !settingsTrigger
    ) {
        console.warn(
            "[HomeSettings] 未找到设置弹窗所需的 HTML 元素。"
        );

        return;
    }


    /* ==================================================
       状态
    ================================================== */

    let isOpen = false;

    let previousFocusElement = null;


    /* ==================================================
       打开设置弹窗
    ================================================== */

    function openSettings() {

        if (isOpen) {
            return;
        }

        previousFocusElement = document.activeElement;

        isOpen = true;

        settingsElement.hidden = false;

        settingsTrigger.setAttribute(
            "aria-expanded",
            "true"
        );

        document.body.classList.add(
            "home-settings-open"
        );

        requestAnimationFrame(function () {

            settingsElement.classList.add(
                "is-open"
            );

            const closeButton = settingsElement.querySelector(
                ".home-settings__close"
            );

            if (closeButton) {

                closeButton.focus();

            } else {

                settingsDialog.focus();

            }

        });

    }


    /* ==================================================
       关闭设置弹窗
    ================================================== */

    function closeSettings() {

        if (!isOpen) {
            return;
        }

        isOpen = false;

        settingsElement.classList.remove(
            "is-open"
        );

        settingsTrigger.setAttribute(
            "aria-expanded",
            "false"
        );

        document.body.classList.remove(
            "home-settings-open"
        );

        settingsElement.hidden = true;


        // 恢复之前的焦点

        if (
            previousFocusElement &&
            typeof previousFocusElement.focus === "function"
        ) {

            previousFocusElement.focus();

        }

        previousFocusElement = null;

    }


    /* ==================================================
       设置按钮
    ================================================== */

    settingsTrigger.addEventListener(
        "click",
        openSettings
    );


    /* ==================================================
       设置弹窗事件
    ================================================== */

    settingsElement.addEventListener(
        "click",
        function (event) {

            const target = event.target;

            if (!(target instanceof Element)) {
                return;
            }


            // 关闭按钮与遮罩

            const closeTarget = target.closest(
                "[data-settings-close]"
            );

            if (
                closeTarget &&
                settingsElement.contains(closeTarget)
            ) {

                closeSettings();

                return;

            }


            // 设置选项

            const option = target.closest(
                "[data-settings-action]"
            );

            if (
                !option ||
                !settingsElement.contains(option)
            ) {
                return;
            }


            const action = option.dataset.settingsAction;

            if (!action) {
                return;
            }


            // 分发事件给对应功能模块

            document.dispatchEvent(
                new CustomEvent(
                    "writing-home-settings-action",
                    {
                        detail: {
                            action: action,
                            element: option
                        }
                    }
                )
            );

        }
    );


    /* ==================================================
       ESC 关闭弹窗
    ================================================== */

    document.addEventListener(
        "keydown",
        function (event) {

            if (
                isOpen &&
                event.key === "Escape"
            ) {

                event.preventDefault();

                closeSettings();

            }

        }
    );


    /* ==================================================
       暴露公共接口
    ================================================== */

    window.WritingHomeSettings = Object.freeze({

        open: openSettings,

        close: closeSettings,

        isOpen: function () {
            return isOpen;
        }

    });

})();
