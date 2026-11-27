// ==UserScript==
// @name         EMS 批量轨迹自动化控制与长截图一体脚本 (v10.0 直连URL跳转+断点续传版)
// @namespace    http://tampermonkey.net/
// @version      10.0
// @description  绕过不稳定的点击跳转，直接拼接mailNo+orderNo构造详情页URL，配合sessionStorage实现跨刷新断点续传
// @author       huangsheng
// @match        https://www.11183.com.cn/*
// @grant        GM_download
// @run-at       document-idle
// @require      https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js
// ==/UserScript==

(function() {
    'use strict';

    const STATE_KEY = 'EMS_AUTOMATION_JOB_V10';

    // ===================== Canvas 渐变防崩溃 =====================
    const origAddColorStop = CanvasGradient.prototype.addColorStop;
    CanvasGradient.prototype.addColorStop = function(offset, color) {
        let safeOffset = Number(offset);
        if (isNaN(safeOffset) || !isFinite(safeOffset) || safeOffset < 0 || safeOffset > 1) safeOffset = 0;
        try { return origAddColorStop.call(this, safeOffset, color); } catch (e) {}
    };

    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const randomSleep = (min = 1000, max = 2000) => sleep(Math.floor(Math.random() * (max - min + 1)) + min);

    function sanitizeFileName(name) {
        return String(name || 'Screenshot').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim();
    }

    function q(sel) { return document.querySelector(sel); }
    function qq(sel) { return Array.from(document.querySelectorAll(sel)); }
    function safeClick(el) {
        if (!el) return;
        try { el.click(); } catch (e) { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); }
    }
    function isVisible(el) {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const s = window.getComputedStyle(el);
        return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden';
    }

    const log = (txt) => {
        const el = q('#ems-msg');
        if (el) { el.innerText = txt; el.scrollTop = el.scrollHeight; }
        console.log('[EMS v10] ' + txt);
    };
    const appendLog = (txt) => {
        const el = q('#ems-msg');
        if (el) { el.innerText += '\n' + txt; el.scrollTop = el.scrollHeight; }
        console.log('[EMS v10] ' + txt);
    };

    // ===================== 状态持久化（核心新增）=====================

    function saveState(state) {
        sessionStorage.setItem(STATE_KEY, JSON.stringify(state));
    }
    function loadState() {
        try {
            const raw = sessionStorage.getItem(STATE_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (e) { return null; }
    }
    function clearState() {
        sessionStorage.removeItem(STATE_KEY);
    }

    // ===================== 核心新增：直接拼接详情页URL（绕过点击）=====================

    function buildDetailUrl(task) {
        const params = new URLSearchParams({
            type: '0',
            status: '1',
            orderNo: task.orderNo || '',
            mailNo: task.mail,
            listType: '0',
            isSubAccount: 'false',
            userId: '',
            userPhone: ''
        });
        return `https://www.11183.com.cn/express_detail?${params.toString()}`;
    }

    // ===================== 下载引擎 =====================

    function downloadCanvasSimple(canvas, safeName) {
        if (typeof GM_download === 'function') {
            canvas.toBlob((blob) => {
                if (!blob) return fallback();
                const url = URL.createObjectURL(blob);
                GM_download({
                    url, name: safeName, saveAs: false,
                    onload: () => URL.revokeObjectURL(url),
                    onerror: () => { URL.revokeObjectURL(url); fallback(); },
                    ontimeout: () => { URL.revokeObjectURL(url); fallback(); }
                });
            }, 'image/png');
        } else fallback();
        function fallback() {
            const link = document.createElement('a');
            link.href = canvas.toDataURL('image/png');
            link.download = safeName;
            link.click();
        }
    }

    // ===================== 失败现场证据采集 =====================

    async function captureDebugEvidence(mailNo, reason) {
        appendLog(`🔬 生成失败证据 [${mailNo}]...`);
        let stateText = `失败诊断 [${mailNo}]\n原因: ${reason}\nURL: ${location.href}\n\n`;

        const tabs = qq('.el-tabs__item');
        stateText += `Tab: ${tabs.map(t => `[${t.innerText.trim()}|active=${t.classList.contains('is-active')}]`).join(' ')}\n`;

        const progressesAll = qq('.progresses');
        stateText += `.progresses数量: ${progressesAll.length}\n`;
        progressesAll.forEach((p, i) => {
            stateText += `[${i}] len=${(p.innerText||'').length} visible=${isVisible(p)}\n`;
        });

        console.log(stateText);

        try {
            window.scrollTo(0, 0);
            await sleep(200);
            const canvas = await html2canvas(document.body, {
                useCORS: true, allowTaint: true, scale: 1, backgroundColor: '#fff', logging: false,
                windowHeight: Math.min(document.documentElement.scrollHeight, 2500)
            });
            downloadCanvasSimple(canvas, `DEBUG_${sanitizeFileName(mailNo)}_${Date.now()}.png`);
        } catch (e) {}
    }

    // ===================== UI 界面 =====================

    function injectUI() {
        if (q('#ems-control-panel')) return;
        const panel = document.createElement('div');
        panel.id = 'ems-control-panel';
        panel.style.cssText = `position:fixed;top:100px;right:20px;z-index:2147483640;background:#fff;border:3px solid #ff6b00;border-radius:12px;padding:15px;width:260px;box-shadow:0 10px 30px rgba(0,0,0,0.25);font-family:"Microsoft YaHei",sans-serif;`;
        panel.innerHTML = `
            <div style="font-weight:bold;margin-bottom:10px;font-size:15px;color:#333;border-bottom:2px solid #ff6b00;padding-bottom:8px;text-align:center;">📦 EMS 批量截图 v10</div>
            <div id="ems-setup-area">
                <div style="margin-bottom:8px;"><label style="font-size:12px;font-weight:bold;">开始日期:</label><input type="date" id="ems-start" style="width:100%;padding:5px;border:1px solid #ccc;border-radius:4px;box-sizing:border-box;"></div>
                <div style="margin-bottom:12px;"><label style="font-size:12px;font-weight:bold;">结束日期:</label><input type="date" id="ems-end" style="width:100%;padding:5px;border:1px solid #ccc;border-radius:4px;box-sizing:border-box;"></div>
                <button id="ems-main-btn" style="width:100%;padding:10px;background:#ff6b00;color:#fff;border:none;border-radius:6px;cursor:pointer;font-weight:bold;">🚀 开始执行</button>
            </div>
            <button id="ems-stop-btn" style="width:100%;padding:8px;background:#c00;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:12px;margin-top:6px;display:none;">⏹ 终止任务</button>
            <div id="ems-progress" style="margin-top:8px;display:none;"><div style="background:#eee;border-radius:4px;overflow:hidden;height:18px;"><div id="ems-progress-bar" style="background:#ff6b00;height:100%;width:0%;color:#fff;font-size:11px;line-height:18px;text-align:center;">0%</div></div></div>
            <div id="ems-msg" style="margin-top:8px;font-size:11px;color:#444;max-height:180px;overflow-y:auto;background:#f5f5f5;padding:6px;border-radius:4px;word-break:break-all;line-height:1.4;border:1px solid #ddd;white-space:pre-wrap;">⏳ V10 已加载...</div>
        `;
        document.body.appendChild(panel);
        q('#ems-main-btn').onclick = startTask;
        q('#ems-stop-btn').onclick = () => {
            if (confirm('确定要终止当前任务吗？')) {
                const state = loadState();
                clearState();
                alert('任务已终止');
                if (state && state.listUrl) location.href = state.listUrl;
                else location.reload();
            }
        };
    }

    function setUIProcessingMode(state) {
        const setup = q('#ems-setup-area');
        const stopBtn = q('#ems-stop-btn');
        const progress = q('#ems-progress');
        if (setup) setup.style.display = 'none';
        if (stopBtn) stopBtn.style.display = 'block';
        if (progress) {
            progress.style.display = 'block';
            const bar = q('#ems-progress-bar');
            const pct = Math.round((state.currentIndex / state.tasks.length) * 100);
            bar.style.width = pct + '%';
            bar.innerText = `${state.currentIndex}/${state.tasks.length}`;
        }
    }

    function autoFillDates() {
        const rows = qq('.orderDash');
        if (rows.length === 0) return false;
        let dates = [];
        rows.forEach(row => {
            const m = row.innerText.match(/\d{4}-\d{2}-\d{2}/);
            if (m) dates.push(m[0]);
        });
        if (dates.length > 0) {
            dates.sort();
            const s = q('#ems-start'), e = q('#ems-end');
            if (s && !s.value) s.value = dates[0];
            if (e && !e.value) e.value = dates[dates.length - 1];
            log(`💡 V10已加载。检测到 ${rows.length} 条订单，日期已自动填：${dates[0]} ~ ${dates[dates.length-1]}`);
            return true;
        }
        return false;
    }

    // ===================== 列表行解析（新增 orderNo 提取）=====================

    function parseRow(row) {
        const text = row.innerText || '';
        const dateM = text.match(/\d{4}-\d{2}-\d{2}/);
        const name = row.querySelector('.orderReceieveName')?.innerText.trim() || '收件人';

        let mailNo = null, orderNo = null;
        row.querySelectorAll('.order-number').forEach(el => {
            const t = el.innerText || '';
            if (t.includes('邮件号')) {
                const m = t.match(/\d{10,}/);
                if (m) mailNo = m[0];
            }
            if (t.includes('订单号')) {
                const m = t.match(/订单号[：\s]*([a-zA-Z0-9]+)/);
                if (m) orderNo = m[1];
            }
        });
        if (!mailNo) {
            const m = text.match(/邮件号[：\s]*(\d{10,})/);
            if (m) mailNo = m[1];
        }
        if (!orderNo) {
            const m = text.match(/订单号[：\s]*([a-zA-Z0-9]{20,})/);
            if (m) orderNo = m[1];
        }

        return { date: dateM ? dateM[0] : null, name, mailNo, orderNo };
    }

    // ===================== 翻页机制（仅扫描阶段使用）=====================

    async function jumpTo(pageNum) {
        const hasPager = !!q('.el-pager');
        if (!hasPager) return pageNum === 1;

        const getActive = () => parseInt(q('.el-pager .number.active')?.innerText.trim() || '1');
        if (getActive() === pageNum) return true;

        const oldMail = q('.orderDash')?.innerText.slice(0, 30) || '';

        for (let attempt = 0; attempt < 12; attempt++) {
            const cur = getActive();
            if (cur === pageNum) return true;

            const btns = qq('.el-pager .number');
            const target = btns.find(b => b.innerText.trim() === String(pageNum));

            if (target) {
                safeClick(target);
            } else {
                const btn = pageNum > cur ? q('.btn-next') : q('.btn-prev');
                if (btn && !btn.classList.contains('is-disabled') && !btn.hasAttribute('disabled')) safeClick(btn);
                else break;
            }

            for (let w = 0; w < 15; w++) {
                await sleep(300);
                if (getActive() === pageNum) {
                    const newMail = q('.orderDash')?.innerText.slice(0, 30) || '';
                    if (newMail && newMail !== oldMail) { await sleep(500); return true; }
                }
            }
        }
        return getActive() === pageNum;
    }

    // ===================== 强制激活轨迹Tab =====================

    async function forceActivateTrackTab() {
        const tabs = qq('.el-tabs__item');
        const trackTab = tabs.find(t => (t.innerText || '').includes('轨迹') || (t.innerText || '').includes('物流'));
        if (trackTab && !trackTab.classList.contains('is-active')) {
            safeClick(trackTab);
            await sleep(1000);
        }
        for (let i = 0; i < 5; i++) {
            const unfoldBtn = q('.unfold-btn') || q('[class*="unfold"]') || q('[class*="expand"]');
            if (unfoldBtn && isVisible(unfoldBtn)) { safeClick(unfoldBtn); await sleep(500); }
            else break;
        }
    }

    // ===================== 等待轨迹内容稳定 =====================

    async function waitForStableTrackContent(maxWaitMs = 15000) {
        const start = Date.now();
        let lastLen = -1, stableCount = 0;

        while (Date.now() - start < maxWaitMs) {
            const pane = q('#pane-1') || qq('.el-tab-pane').find(p => isVisible(p));
            const progresses = pane ? pane.querySelector('.progresses') : q('.progresses');
            if (progresses) {
                const txt = (progresses.innerText || '').trim();
                if (txt.length > 5) {
                    if (txt.length === lastLen) {
                        stableCount++;
                        if (stableCount >= 2) return { pane, progresses };
                    } else { stableCount = 0; lastLen = txt.length; }
                }
            }
            await sleep(400);
        }

        const pane = q('#pane-1') || qq('.el-tab-pane').find(p => isVisible(p));
        const progresses = pane ? pane.querySelector('.progresses') : q('.progresses');
        if (progresses && progresses.innerText.trim().length > 0) return { pane, progresses };
        return null;
    }

    // ===================== 截图执行 =====================

    async function doScreenshot(pane, progresses, fileName, mailNo, receiverName) {
        const mailEl = q('.orderCopy') || q('.mail-number');
        let mailText = mailEl ? (mailEl.innerText || '').replace(/\s+/g, ' ').trim() : '';
        if (!mailText || mailText === '邮件号：') mailText = `邮件号：${mailNo}`;

        window.scrollTo(0, 0);
        await sleep(300);

        const paneRect = pane.getBoundingClientRect ? pane.getBoundingClientRect() : { width: 680 };
        const progressRect = progresses.getBoundingClientRect();
        const width = Math.ceil(Math.max(paneRect.width || 0, progressRect.width || 0, 650));

        const wrapper = document.createElement('div');
        wrapper.id = 'ems-track-snapshot';
        wrapper.style.cssText = `position:fixed;left:0;top:0;z-index:2147483646;background:#fff;box-sizing:border-box;padding:20px;width:${width}px;pointer-events:none;`;

        const header = document.createElement('div');
        header.innerHTML = `<div style="font-size:16px;font-weight:600;color:#222;">${mailText}</div><div style="font-size:13px;color:#666;margin-top:4px;">收件人：${receiverName}</div>`;
        header.style.cssText = 'padding-bottom:12px;border-bottom:1px solid #eee;margin-bottom:12px;';

        const clone = progresses.cloneNode(true);
        clone.style.marginTop = '12px';
        clone.querySelectorAll('*').forEach(el => {
            if (el.style) {
                if (el.style.background && el.style.background.includes('gradient')) el.style.background = '#ffffff';
                if (el.style.display === 'none') el.style.display = '';
            }
        });

        wrapper.appendChild(header);
        wrapper.appendChild(clone);
        document.body.appendChild(wrapper);

        const panel = q('#ems-control-panel');
        if (panel) panel.style.display = 'none';
        const footer = q('footer') || q('.footer') || q('#footer');
        const footerDisp = footer ? footer.style.display : null;
        if (footer) footer.style.display = 'none';

        try {
            wrapper.scrollIntoView({ block: 'start', inline: 'nearest' });
            await sleep(400);
            const canvas = await html2canvas(wrapper, {
                useCORS: true, allowTaint: true, scale: 2, backgroundColor: '#ffffff', logging: false,
                scrollX: 0, scrollY: -window.scrollY
            });
            downloadCanvasSimple(canvas, `${sanitizeFileName(fileName)}.png`);
        } finally {
            wrapper.remove();
            if (panel) panel.style.display = 'block';
            if (footer) footer.style.display = footerDisp;
        }
    }

    // ===================== 核心：断点续传主循环 =====================

    async function resumeJob() {
        const state = loadState();
        if (!state) return false;

        setUIProcessingMode(state);

        if (state.currentIndex >= state.tasks.length) {
            clearState();
            alert(`🎉 全部完成！成功 ${state.ok} 个，失败 ${state.fail} 个，共 ${state.tasks.length} 个`);
            location.href = state.listUrl;
            return true;
        }

        const task = state.tasks[state.currentIndex];
        const params = new URLSearchParams(location.search);
        const isOnCorrectDetail = location.pathname.includes('express_detail') && params.get('mailNo') === task.mail;

        if (!isOnCorrectDetail) {
            log(`🚀 (${state.currentIndex + 1}/${state.tasks.length}) 正在直连跳转: ${task.mail}`);
            await sleep(300);
            location.href = buildDetailUrl(task);
            return true;
        }

        log(`📸 (${state.currentIndex + 1}/${state.tasks.length}) 已到达详情页，正在处理: ${task.mail}`);

        try {
            await forceActivateTrackTab();
            const result = await waitForStableTrackContent(15000);
            if (!result) {
                await captureDebugEvidence(task.mail, '直连跳转后轨迹仍未加载');
                state.fail++;
                appendLog(`❌ 失败: ${task.mail}（已生成现场证据）`);
            } else {
                await doScreenshot(result.pane, result.progresses, `${task.name}_${task.mail}`, task.mail, task.name);
                state.ok++;
                appendLog(`✅ 成功: ${task.name}_${task.mail}`);
            }
        } catch (e) {
            state.fail++;
            appendLog(`❌ 异常 [${task.mail}]: ${e.message}`);
        }

        state.currentIndex++;
        saveState(state);
        await randomSleep(800, 1500);

        if (state.currentIndex >= state.tasks.length) {
            clearState();
            alert(`🎉 全部完成！成功 ${state.ok} 个，失败 ${state.fail} 个`);
            location.href = state.listUrl;
            return true;
        }

        const nextTask = state.tasks[state.currentIndex];
        location.href = buildDetailUrl(nextTask);
        return true;
    }

    // ===================== 启动新任务（扫描阶段）=====================

    async function startTask() {
        const start = q('#ems-start').value, end = q('#ems-end').value;
        if (!start || !end) return alert('请选择日期范围！');

        const mainBtn = q('#ems-main-btn');
        mainBtn.disabled = true;
        mainBtn.innerText = '⏳ 扫描中...';

        try {
            const taskMap = new Map();
            let curPage = 1;
            const listUrl = location.href;

            log('🔍 V10运行中：开始扫描订单列表...');

            while (true) {
                for (let i = 0; i < 15; i++) {
                    if (qq('.orderDash').length > 0) break;
                    await sleep(400);
                }
                const rows = qq('.orderDash');
                if (rows.length === 0) break;

                let newCount = 0;
                rows.forEach(row => {
                    const info = parseRow(row);
                    if (info.date && info.date >= start && info.date <= end && info.mailNo) {
                        if (!taskMap.has(info.mailNo)) {
                            taskMap.set(info.mailNo, { page: curPage, name: info.name, mail: info.mailNo, orderNo: info.orderNo });
                            newCount++;
                        }
                    }
                });

                log(`[扫描] 第 ${curPage} 页：新增 ${newCount} 条，累计 ${taskMap.size} 条`);

                const next = q('.btn-next');
                const noMore = !next || next.classList.contains('is-disabled') || next.hasAttribute('disabled');
                const pagerNums = qq('.el-pager .number');
                const maxPage = pagerNums.length ? parseInt(pagerNums[pagerNums.length - 1].innerText.trim()) : curPage;

                if (noMore || curPage >= maxPage) break;
                curPage++;
                if (!await jumpTo(curPage)) break;
                await randomSleep(800, 1200);
            }

            const tasks = Array.from(taskMap.values());
            if (tasks.length === 0) {
                log('⚠️ 未找到符合条件的订单');
                mainBtn.disabled = false;
                mainBtn.innerText = '🚀 开始执行';
                return;
            }

            const missingOrderNo = tasks.filter(t => !t.orderNo).length;
            log(`🚀 扫描完成，共 ${tasks.length} 条唯一订单（其中 ${missingOrderNo} 条未提取到订单号）\n即将开始直连跳转截图...`);

            const newState = {
                tasks, currentIndex: 0, ok: 0, fail: 0, listUrl
            };
            saveState(newState);

            await randomSleep(1000, 1500);
            await resumeJob();

        } catch (e) {
            log('❌ 错误: ' + e.message);
            mainBtn.disabled = false;
            mainBtn.innerText = '🚀 开始执行';
        }
    }

    // ===================== 初始化入口 =====================

    const timer = setInterval(async () => {
        if (document.body) {
            clearInterval(timer);
            injectUI();

            const state = loadState();
            if (state) {
                await resumeJob();
            } else {
                autoFillDates();
            }
        }
    }, 800);

})();