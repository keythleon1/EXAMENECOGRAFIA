/**
 * Lógica del Examen - Ecosonografía Abdominal, Ocular, Cardíaca, Pediátrica y Pulmonar
 * Especialización en Ecosonografía Diagnóstica - Dra. Jhalnie D´Elias
 * Escala de Calificación: 1 al 10 | Cronómetro: 45 min (90 seg por pregunta)
 * Clave Única: ECONEW1514 | Única Clave de Reingreso: 2410
 */

(function () {
    'use strict';

    const STORAGE_PREFIX = 'econew_v1_';
    const STORAGE_KEYS = {
        disqualified: STORAGE_PREFIX + 'disqualified',
        results: STORAGE_PREFIX + 'results',
        activeExam: STORAGE_PREFIX + 'active_exam',
        keyConsumedPrefix: STORAGE_PREFIX + 'key_consumed_'
    };

    // Estado Global de la Aplicación
    const state = {
        currentStep: 'register',
        pendingAccessKey: '',
        student: {
            nombre: '',
            apellido: '',
            cedula: '',
            email: '',
            startTime: null,
            submitTime: null
        },
        currentQuestionIndex: 0,
        visitedQuestions: new Set([0]),
        answers: {}, // { [questionId]: optionId }

        // Cronómetros
        globalTimeRemaining: EXAM_CONFIG.totalSeconds,
        questionTimeRemaining: EXAM_CONFIG.timePerQuestionSeconds,
        timerIntervalId: null,

        // Seguridad
        isExamActive: false,
        isDisqualified: false,
        hasEnteredFullscreen: false,
        disqualificationReason: '',
        disqualificationTime: null,
        securityGracePeriod: false
    };

    // Referencias al DOM
    const dom = {
        // Pasos / Pantallas
        stepRegister: document.getElementById('stepRegister'),
        stepSecurityWarning: document.getElementById('stepSecurityWarning'),
        stepExamActive: document.getElementById('stepExamActive'),
        stepDisqualified: document.getElementById('stepDisqualified'),
        stepResults: document.getElementById('stepResults'),

        // Formulario Registro
        registrationForm: document.getElementById('registrationForm'),
        studentNombre: document.getElementById('studentNombre'),
        studentApellido: document.getElementById('studentApellido'),
        studentCedula: document.getElementById('studentCedula'),
        studentEmail: document.getElementById('studentEmail'),
        accessKeyInput: document.getElementById('accessKeyInput'),
        registerNoticeBox: document.getElementById('registerNoticeBox'),
        registerErrorBox: document.getElementById('registerErrorBox'),

        // Pantalla Seguridad
        acceptSecurityCheckbox: document.getElementById('acceptSecurityCheckbox'),
        btnBackToRegister: document.getElementById('btnBackToRegister'),
        btnStartExam: document.getElementById('btnStartExam'),

        // Sala de Examen
        examStudentName: document.getElementById('examStudentName'),
        examStudentCedula: document.getElementById('examStudentCedula'),
        globalTimerDisplay: document.getElementById('globalTimerDisplay'),
        questionTimerBox: document.getElementById('questionTimerBox'),
        questionTimerDisplay: document.getElementById('questionTimerDisplay'),
        questionProgressBar: document.getElementById('questionProgressBar'),
        answeredCount: document.getElementById('answeredCount'),
        totalQuestionsCount: document.getElementById('totalQuestionsCount'),
        questionsNavGrid: document.getElementById('questionsNavGrid'),
        activeQuestionContainer: document.getElementById('activeQuestionContainer'),
        btnPrevQuestion: document.getElementById('btnPrevQuestion'),
        btnNextQuestion: document.getElementById('btnNextQuestion'),
        btnSubmitExam: document.getElementById('btnSubmitExam'),

        // Modales
        submitConfirmModal: document.getElementById('submitConfirmModal'),
        modalAnsweredCount: document.getElementById('modalAnsweredCount'),
        modalTotalCount: document.getElementById('modalTotalCount'),
        modalUnansweredWarning: document.getElementById('modalUnansweredWarning'),
        btnCancelSubmit: document.getElementById('btnCancelSubmit'),
        btnConfirmSubmit: document.getElementById('btnConfirmSubmit'),

        // Pantalla Descalificación
        disqReasonText: document.getElementById('disqReasonText'),
        disqStudentName: document.getElementById('disqStudentName'),
        disqStudentCedula: document.getElementById('disqStudentCedula'),
        disqStudentEmail: document.getElementById('disqStudentEmail'),
        disqTimestamp: document.getElementById('disqTimestamp'),
        btnDownloadDisqPdf: document.getElementById('btnDownloadDisqPdf'),
        disqReentryBox: document.getElementById('disqReentryBox'),
        disqReentryKeyInput: document.getElementById('disqReentryKeyInput'),
        btnDisqReentryUnlock: document.getElementById('btnDisqReentryUnlock'),
        disqReentryError: document.getElementById('disqReentryError'),

        // Pantalla Resultados / Constancia
        resStudentName: document.getElementById('resStudentName'),
        resStudentCedula: document.getElementById('resStudentCedula'),
        resStudentEmail: document.getElementById('resStudentEmail'),
        resSubmitDate: document.getElementById('resSubmitDate'),
        resConstanciaStatement: document.getElementById('resConstanciaStatement'),
        resFinalScore: document.getElementById('resFinalScore'),
        resPercentage: document.getElementById('resPercentage'),
        resFinalStatus: document.getElementById('resFinalStatus'),
        resultsBreakdownContainer: document.getElementById('resultsBreakdownContainer'),
        sigStudentName: document.getElementById('sigStudentName'),
        sigStudentCedula: document.getElementById('sigStudentCedula'),
        btnDownloadPdf: document.getElementById('btnDownloadPdf'),
        resReentryBox: document.getElementById('resReentryBox'),
        resReentryKeyInput: document.getElementById('resReentryKeyInput'),
        btnResReentryUnlock: document.getElementById('btnResReentryUnlock'),
        resReentryError: document.getElementById('resReentryError')
    };

    // Inicialización del Módulo
    function init() {
        cleanupLegacyExamStorage();
        checkExistingSession();
        setupEventListeners();
        setupAntiCheatGlobalGuards();
    }

    // Limpiar cualquier rastro en caché de exámenes anteriores (ej. Doppler / ECOFAST2410)
    function cleanupLegacyExamStorage() {
        try {
            for (let i = localStorage.length - 1; i >= 0; i--) {
                const key = localStorage.key(i);
                if (!key) continue;
                const lower = key.toLowerCase();
                if (
                    key.startsWith('ecofast_') ||
                    lower.includes('doppler') ||
                    lower.includes('dopler') ||
                    lower.includes('ecofast2410')
                ) {
                    localStorage.removeItem(key);
                }
            }
        } catch (e) {
            console.warn('No se pudo limpiar almacenamiento previo:', e);
        }
    }

    function getConsumedKeyStorageName(key) {
        return STORAGE_KEYS.keyConsumedPrefix + String(key || '').trim().toUpperCase();
    }

    function isKeyConsumed(key) {
        return localStorage.getItem(getConsumedKeyStorageName(key)) === 'true';
    }

    function markKeyConsumed(key) {
        localStorage.setItem(getConsumedKeyStorageName(key), 'true');
    }

    // Verificar si ya existe una sesión activa interrumpida, descalificada o finalizada
    function checkExistingSession() {
        const activeExamRaw = localStorage.getItem(STORAGE_KEYS.activeExam);
        if (activeExamRaw) {
            try {
                const activeData = JSON.parse(activeExamRaw);
                const disqData = {
                    student: activeData.student || {
                        nombre: 'Residente',
                        apellido: '',
                        cedula: '--',
                        email: '--'
                    },
                    reason: 'Infracción detectada: Cierre, recarga o abandono inesperado de la pantalla durante la evaluación.',
                    timestamp: new Date().toLocaleString('es-VE'),
                    score: 1.0
                };
                localStorage.setItem(STORAGE_KEYS.disqualified, JSON.stringify(disqData));
                localStorage.removeItem(STORAGE_KEYS.activeExam);
                showDisqualificationScreen(disqData);
                return;
            } catch (e) {
                localStorage.removeItem(STORAGE_KEYS.activeExam);
            }
        }

        const savedDisq = localStorage.getItem(STORAGE_KEYS.disqualified);
        if (savedDisq) {
            try {
                const disqData = JSON.parse(savedDisq);
                showDisqualificationScreen(disqData);
                return;
            } catch (e) {
                localStorage.removeItem(STORAGE_KEYS.disqualified);
            }
        }

        const savedResults = localStorage.getItem(STORAGE_KEYS.results);
        if (savedResults) {
            try {
                const resultsData = JSON.parse(savedResults);
                showResultsScreen(resultsData);
                return;
            } catch (e) {
                localStorage.removeItem(STORAGE_KEYS.results);
            }
        }
    }

    // Event Listeners Principales
    function setupEventListeners() {
        dom.registrationForm.addEventListener('submit', handleRegistrationSubmit);

        dom.acceptSecurityCheckbox.addEventListener('change', function () {
            dom.btnStartExam.disabled = !this.checked;
        });

        dom.btnBackToRegister.addEventListener('click', () => {
            switchStep('register');
        });

        dom.btnStartExam.addEventListener('click', startExamSession);

        // Navegación entre preguntas
        dom.btnPrevQuestion.addEventListener('click', goToPreviousQuestion);
        dom.btnNextQuestion.addEventListener('click', goToNextQuestion);

        // Envío de Examen
        dom.btnSubmitExam.addEventListener('click', openSubmitConfirmModal);
        dom.btnCancelSubmit.addEventListener('click', closeSubmitConfirmModal);
        dom.btnConfirmSubmit.addEventListener('click', finalizeAndScoreExam);

        // Descargas Directas en PDF
        if (dom.btnDownloadPdf) {
            dom.btnDownloadPdf.addEventListener('click', downloadResultsPdf);
        }
        if (dom.btnDownloadDisqPdf) {
            dom.btnDownloadDisqPdf.addEventListener('click', downloadDisqualificationPdf);
        }

        // Reingreso exclusivo con clave autorizada ("2410")
        if (dom.btnDisqReentryUnlock) {
            dom.btnDisqReentryUnlock.addEventListener('click', () => {
                handleReentryUnlock(dom.disqReentryKeyInput, dom.disqReentryError);
            });
        }
        if (dom.disqReentryKeyInput) {
            dom.disqReentryKeyInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    handleReentryUnlock(dom.disqReentryKeyInput, dom.disqReentryError);
                }
            });
        }

        if (dom.btnResReentryUnlock) {
            dom.btnResReentryUnlock.addEventListener('click', () => {
                handleReentryUnlock(dom.resReentryKeyInput, dom.resReentryError);
            });
        }
        if (dom.resReentryKeyInput) {
            dom.resReentryKeyInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    handleReentryUnlock(dom.resReentryKeyInput, dom.resReentryError);
                }
            });
        }
    }

    // Cambiar de pantalla visible
    function switchStep(stepName) {
        state.currentStep = stepName;
        const steps = [
            { name: 'register', el: dom.stepRegister },
            { name: 'warning', el: dom.stepSecurityWarning },
            { name: 'exam', el: dom.stepExamActive },
            { name: 'disqualified', el: dom.stepDisqualified },
            { name: 'results', el: dom.stepResults }
        ];

        steps.forEach(s => {
            if (s.name === stepName) {
                s.el.classList.add('active');
            } else {
                s.el.classList.remove('active');
            }
        });

        window.scrollTo(0, 0);
    }

    // Validación de Registro
    function handleRegistrationSubmit(e) {
        e.preventDefault();
        hideRegisterMessages();

        const nombre = dom.studentNombre.value.trim();
        const apellido = dom.studentApellido.value.trim();
        const cedula = dom.studentCedula.value.trim();
        const email = dom.studentEmail.value.trim();
        const keyEntered = dom.accessKeyInput.value.trim().toUpperCase();

        if (!nombre || !apellido || !cedula || !email || !keyEntered) {
            showRegisterError('Todos los campos son obligatorios para el residente.');
            return;
        }

        const primaryKey = EXAM_CONFIG.accessKey.toUpperCase();
        const retryKey = EXAM_CONFIG.retryKey.toUpperCase();

        if (keyEntered !== primaryKey && keyEntered !== retryKey) {
            showRegisterError('Clave de acceso incorrecta. Verifique la clave oficial suministrada por la Dra. Jhalnie D´Elias.');
            return;
        }

        if (isKeyConsumed(keyEntered)) {
            if (keyEntered === primaryKey) {
                showRegisterError(
                    `La clave de acceso (${primaryKey}) permite una sola oportunidad y ya fue utilizada en este equipo. ` +
                    'La única forma de ingresar nuevamente es con la clave de reingreso autorizada por la docente.'
                );
            } else {
                showRegisterError(`La clave de reingreso (${retryKey}) ya fue utilizada en este equipo.`);
            }
            return;
        }

        state.student.nombre = nombre;
        state.student.apellido = apellido;
        state.student.cedula = cedula;
        state.student.email = email;
        state.pendingAccessKey = keyEntered;

        dom.acceptSecurityCheckbox.checked = false;
        dom.btnStartExam.disabled = true;

        switchStep('warning');
    }

    function showRegisterError(msg) {
        if (!dom.registerErrorBox) return;
        dom.registerErrorBox.textContent = msg;
        dom.registerErrorBox.style.display = 'block';
    }

    function showRegisterNotice(msg) {
        if (!dom.registerNoticeBox) return;
        dom.registerNoticeBox.textContent = msg;
        dom.registerNoticeBox.style.display = 'block';
    }

    function hideRegisterMessages() {
        if (dom.registerErrorBox) {
            dom.registerErrorBox.style.display = 'none';
            dom.registerErrorBox.textContent = '';
        }
        if (dom.registerNoticeBox) {
            dom.registerNoticeBox.style.display = 'none';
            dom.registerNoticeBox.textContent = '';
        }
    }

    // Desbloqueo exclusivo con la clave de reingreso ("2410")
    function handleReentryUnlock(inputEl, errorEl) {
        if (!inputEl || !errorEl) return;

        errorEl.style.display = 'none';
        errorEl.textContent = '';

        const keyEntered = inputEl.value.trim().toUpperCase();
        const primaryKey = EXAM_CONFIG.accessKey.toUpperCase();
        const retryKey = EXAM_CONFIG.retryKey.toUpperCase();

        if (!keyEntered) {
            errorEl.textContent = 'Introduzca la clave de reingreso suministrada por la docente.';
            errorEl.style.display = 'block';
            return;
        }

        if (keyEntered === primaryKey) {
            errorEl.textContent = `La clave ${primaryKey} permite una sola oportunidad y ya fue utilizada. Debe ingresar con la clave de reingreso autorizada.`;
            errorEl.style.display = 'block';
            return;
        }

        if (keyEntered !== retryKey) {
            errorEl.textContent = 'Clave de reingreso incorrecta. Solicite la clave autorizada a la Dra. Jhalnie D´Elias.';
            errorEl.style.display = 'block';
            return;
        }

        if (isKeyConsumed(retryKey)) {
            errorEl.textContent = `La clave de reingreso (${retryKey}) ya fue utilizada en este equipo.`;
            errorEl.style.display = 'block';
            return;
        }

        // Pre-cargar datos del estudiante en el formulario de ingreso con la clave de reingreso
        if (state.student.nombre && dom.studentNombre) dom.studentNombre.value = state.student.nombre;
        if (state.student.apellido && dom.studentApellido) dom.studentApellido.value = state.student.apellido;
        if (state.student.cedula && dom.studentCedula) dom.studentCedula.value = state.student.cedula;
        if (state.student.email && dom.studentEmail) dom.studentEmail.value = state.student.email;
        if (dom.accessKeyInput) dom.accessKeyInput.value = retryKey;

        inputEl.value = '';
        hideRegisterMessages();
        showRegisterNotice('Clave de reingreso autorizada. Confirme sus datos y continúe para iniciar su nueva oportunidad.');

        switchStep('register');
    }

    // Inicio de la Evaluación
    function startExamSession() {
        const keyToConsume = (state.pendingAccessKey || dom.accessKeyInput.value || '').trim().toUpperCase();
        const primaryKey = EXAM_CONFIG.accessKey.toUpperCase();
        const retryKey = EXAM_CONFIG.retryKey.toUpperCase();

        if ((keyToConsume !== primaryKey && keyToConsume !== retryKey) || isKeyConsumed(keyToConsume)) {
            switchStep('register');
            showRegisterError('Clave inválida o ya utilizada. Introduzca una clave autorizada vigente.');
            return;
        }

        // Consumir la clave usada (1 sola oportunidad) y limpiar resultados previos
        markKeyConsumed(keyToConsume);
        localStorage.removeItem(STORAGE_KEYS.disqualified);
        localStorage.removeItem(STORAGE_KEYS.results);

        state.student.startTime = new Date().toLocaleString('es-VE');
        state.student.submitTime = null;
        state.answers = {};
        state.currentQuestionIndex = 0;
        state.visitedQuestions = new Set([0]);
        state.isExamActive = true;
        state.isDisqualified = false;
        state.hasEnteredFullscreen = false;
        state.securityGracePeriod = true;
        state.globalTimeRemaining = EXAM_CONFIG.totalSeconds;
        state.questionTimeRemaining = EXAM_CONFIG.timePerQuestionSeconds;

        localStorage.setItem(STORAGE_KEYS.activeExam, JSON.stringify({
            student: state.student,
            keyUsed: keyToConsume,
            startTime: state.student.startTime
        }));

        if (document.documentElement.requestFullscreen) {
            document.documentElement.requestFullscreen().then(() => {
                state.hasEnteredFullscreen = true;
            }).catch(() => {});
        } else if (document.documentElement.webkitRequestFullscreen) {
            try {
                document.documentElement.webkitRequestFullscreen();
                state.hasEnteredFullscreen = true;
            } catch (e) {}
        }

        dom.examStudentName.textContent = `${state.student.nombre} ${state.student.apellido}`;
        dom.examStudentCedula.textContent = state.student.cedula;
        dom.totalQuestionsCount.textContent = EXAM_QUESTIONS.length;

        renderQuestionsNavGrid();
        renderCurrentQuestion();

        switchStep('exam');

        setTimeout(() => {
            state.securityGracePeriod = false;
            if (isFullscreenActive()) {
                state.hasEnteredFullscreen = true;
            }
        }, 1200);

        setupExamSecurityWatchers();
        startDualTimer();
    }

    function isFullscreenActive() {
        return !!(
            document.fullscreenElement ||
            document.webkitFullscreenElement ||
            document.mozFullScreenElement ||
            document.msFullscreenElement
        );
    }

    function exitFullscreenSafely() {
        try {
            if (document.fullscreenElement && document.exitFullscreen) {
                document.exitFullscreen().catch(() => {});
            } else if (document.webkitFullscreenElement && document.webkitExitFullscreen) {
                document.webkitExitFullscreen();
            }
        } catch (e) {}
    }

    // =========================================================================
    // CRONÓMETROS: GLOBAL (45 MIN) Y POR PREGUNTA (90 SEG)
    // =========================================================================
    function startDualTimer() {
        if (state.timerIntervalId) {
            clearInterval(state.timerIntervalId);
        }

        updateTimersDisplay();

        state.timerIntervalId = setInterval(() => {
            if (!state.isExamActive) {
                clearInterval(state.timerIntervalId);
                return;
            }

            state.globalTimeRemaining--;
            if (state.globalTimeRemaining <= 0) {
                state.globalTimeRemaining = 0;
                clearInterval(state.timerIntervalId);
                finalizeAndScoreExam();
                return;
            }

            state.questionTimeRemaining--;
            if (state.questionTimeRemaining <= 0) {
                if (state.currentQuestionIndex < EXAM_QUESTIONS.length - 1) {
                    goToNextQuestion();
                } else {
                    const nextUnvisited = EXAM_QUESTIONS.findIndex((_, idx) => !state.visitedQuestions.has(idx));
                    if (nextUnvisited !== -1) {
                        jumpToQuestion(nextUnvisited);
                    } else {
                        clearInterval(state.timerIntervalId);
                        finalizeAndScoreExam();
                        return;
                    }
                }
            }

            updateTimersDisplay();
        }, 1000);
    }

    function formatTime(seconds) {
        const safeSecs = Math.max(0, seconds);
        const mins = Math.floor(safeSecs / 60);
        const secs = safeSecs % 60;
        return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }

    function updateTimersDisplay() {
        dom.globalTimerDisplay.textContent = formatTime(state.globalTimeRemaining);
        dom.questionTimerDisplay.textContent = formatTime(state.questionTimeRemaining);

        const percentRemaining = Math.max(0, Math.min(100, (state.questionTimeRemaining / EXAM_CONFIG.timePerQuestionSeconds) * 100));
        dom.questionProgressBar.style.width = `${percentRemaining}%`;

        const qDisplayInline = document.getElementById('qDisplayInline');
        if (qDisplayInline) {
            qDisplayInline.textContent = formatTime(state.questionTimeRemaining);
        }

        if (state.questionTimeRemaining <= 15) {
            dom.questionTimerBox.classList.add('timer-urgent');
            const qCountEl = document.getElementById('activeQuestionCountdown');
            if (qCountEl) qCountEl.classList.add('urgent');
        } else {
            dom.questionTimerBox.classList.remove('timer-urgent');
            const qCountEl = document.getElementById('activeQuestionCountdown');
            if (qCountEl) qCountEl.classList.remove('urgent');
        }
    }

    // =========================================================================
    // NAVEGACIÓN Y RENDERIZADO DE PREGUNTAS
    // =========================================================================
    function renderQuestionsNavGrid() {
        dom.questionsNavGrid.innerHTML = '';
        EXAM_QUESTIONS.forEach((q, index) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'nav-q-btn';
            btn.id = `nav-btn-${q.id}`;
            btn.textContent = index + 1;
            btn.title = `Ir a Pregunta ${index + 1}`;

            btn.addEventListener('click', () => {
                jumpToQuestion(index);
            });

            dom.questionsNavGrid.appendChild(btn);
        });
    }

    function updateNavGridStatus() {
        EXAM_QUESTIONS.forEach((q, index) => {
            const btn = document.getElementById(`nav-btn-${q.id}`);
            if (!btn) return;

            if (state.answers[q.id]) {
                btn.classList.add('answered');
            } else {
                btn.classList.remove('answered');
            }

            if (index === state.currentQuestionIndex) {
                btn.classList.add('active-current');
            } else {
                btn.classList.remove('active-current');
            }
        });
    }

    function renderCurrentQuestion() {
        const q = EXAM_QUESTIONS[state.currentQuestionIndex];
        const qNumber = state.currentQuestionIndex + 1;
        const totalQ = EXAM_QUESTIONS.length;

        dom.activeQuestionContainer.innerHTML = '';

        const qBlock = document.createElement('div');
        qBlock.className = 'question-block';

        const topBar = document.createElement('div');
        topBar.className = 'question-top-bar';
        topBar.innerHTML = `
            <span class="question-number-tag">Pregunta ${qNumber} de ${totalQ}</span>
            <span class="question-countdown-display" id="activeQuestionCountdown">Tiempo pregunta: <span id="qDisplayInline">${formatTime(state.questionTimeRemaining)}</span></span>
        `;
        qBlock.appendChild(topBar);

        if (q.block) {
            const blockBadge = document.createElement('div');
            blockBadge.className = 'question-block-badge';
            blockBadge.textContent = q.block;
            qBlock.appendChild(blockBadge);
        }

        const text = document.createElement('div');
        text.className = 'question-text';
        text.textContent = `${qNumber}. ${q.question}`;
        qBlock.appendChild(text);

        const optionsGroup = document.createElement('div');
        optionsGroup.className = 'options-group';

        q.options.forEach(opt => {
            const isSelected = state.answers[q.id] === opt.id;
            const optItem = document.createElement('label');
            optItem.className = 'option-item' + (isSelected ? ' selected' : '');
            optItem.id = `opt-${q.id}-${opt.id}`;

            const radio = document.createElement('input');
            radio.type = 'radio';
            radio.name = `question_${q.id}`;
            radio.value = opt.id;
            radio.checked = isSelected;

            radio.addEventListener('change', () => {
                selectOption(q.id, opt.id);
            });

            const textSpan = document.createElement('span');
            textSpan.className = 'option-text';
            textSpan.textContent = `${opt.id.toUpperCase()}) ${opt.text}`;

            optItem.appendChild(radio);
            optItem.appendChild(textSpan);
            optionsGroup.appendChild(optItem);
        });

        qBlock.appendChild(optionsGroup);
        dom.activeQuestionContainer.appendChild(qBlock);

        dom.btnPrevQuestion.disabled = (state.currentQuestionIndex === 0);
        dom.btnSubmitExam.style.display = 'inline-block';
        if (state.currentQuestionIndex === totalQ - 1) {
            dom.btnNextQuestion.style.display = 'none';
        } else {
            dom.btnNextQuestion.style.display = 'inline-block';
            dom.btnNextQuestion.textContent = 'Siguiente Pregunta »';
        }

        updateNavGridStatus();
        updateAnsweredCount();
    }

    function selectOption(questionId, optionId) {
        state.answers[questionId] = optionId;

        const qBlock = dom.activeQuestionContainer.querySelector('.question-block');
        if (qBlock) {
            const options = qBlock.querySelectorAll('.option-item');
            options.forEach(opt => opt.classList.remove('selected'));
            const currentOpt = document.getElementById(`opt-${questionId}-${optionId}`);
            if (currentOpt) currentOpt.classList.add('selected');
        }

        updateNavGridStatus();
        updateAnsweredCount();
    }

    function updateAnsweredCount() {
        const count = Object.keys(state.answers).length;
        dom.answeredCount.textContent = count;
    }

    function resetQuestionTimerCapped() {
        state.questionTimeRemaining = Math.min(
            EXAM_CONFIG.timePerQuestionSeconds,
            Math.max(1, state.globalTimeRemaining)
        );
    }

    function jumpToQuestion(index) {
        if (index < 0 || index >= EXAM_QUESTIONS.length) return;
        state.currentQuestionIndex = index;
        state.visitedQuestions.add(index);
        resetQuestionTimerCapped();
        renderCurrentQuestion();
        updateTimersDisplay();
    }

    function goToNextQuestion() {
        if (state.currentQuestionIndex < EXAM_QUESTIONS.length - 1) {
            state.currentQuestionIndex++;
            state.visitedQuestions.add(state.currentQuestionIndex);
            resetQuestionTimerCapped();
            renderCurrentQuestion();
            updateTimersDisplay();
        }
    }

    function goToPreviousQuestion() {
        if (state.currentQuestionIndex > 0) {
            state.currentQuestionIndex--;
            state.visitedQuestions.add(state.currentQuestionIndex);
            resetQuestionTimerCapped();
            renderCurrentQuestion();
            updateTimersDisplay();
        }
    }

    // =========================================================================
    // SISTEMA ANTI-FRAUDE (DESCALIFICACIÓN AUTOMÁTICA)
    // =========================================================================
    function setupExamSecurityWatchers() {
        document.addEventListener('visibilitychange', onVisibilityChange);
        window.addEventListener('blur', onWindowBlur);
        document.addEventListener('fullscreenchange', onFullscreenChange);
        document.addEventListener('webkitfullscreenchange', onFullscreenChange);
        window.addEventListener('beforeunload', onBeforeUnload);
        window.addEventListener('pagehide', onPageHide);
    }

    function removeExamSecurityWatchers() {
        document.removeEventListener('visibilitychange', onVisibilityChange);
        window.removeEventListener('blur', onWindowBlur);
        document.removeEventListener('fullscreenchange', onFullscreenChange);
        document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
        window.removeEventListener('beforeunload', onBeforeUnload);
        window.removeEventListener('pagehide', onPageHide);
    }

    function onVisibilityChange() {
        if (!state.isExamActive) return;

        if (document.hidden) {
            triggerDisqualification('Infracción detectada: Salió de la pantalla del examen, cambió de pestaña o minimizó el navegador.');
        }
    }

    function onWindowBlur() {
        if (!state.isExamActive || state.securityGracePeriod) return;

        setTimeout(() => {
            if (!document.hasFocus() && state.isExamActive && !state.securityGracePeriod) {
                triggerDisqualification('Infracción detectada: Pérdida del foco de pantalla por intento de abrir o cambiar a otra aplicación.');
            }
        }, 150);
    }

    function onFullscreenChange() {
        if (isFullscreenActive()) {
            state.hasEnteredFullscreen = true;
            return;
        }
        if (state.hasEnteredFullscreen && state.isExamActive && !state.securityGracePeriod) {
            triggerDisqualification('Infracción detectada: Salió del modo de pantalla completa durante la evaluación.');
        }
    }

    function onPageHide() {
        if (state.isExamActive) {
            triggerDisqualification('Infracción detectada: Abandono o cierre de la página durante el examen.');
        }
    }

    function onBeforeUnload(e) {
        if (state.isExamActive) {
            triggerDisqualification('Infracción detectada: Intento de recarga o cierre forzado de la evaluación.');
            e.preventDefault();
            e.returnValue = 'El examen está activo. Si sale ahora será descalificado automáticamente con nota 01/10.';
            return e.returnValue;
        }
    }

    function triggerDisqualification(reason) {
        if (!state.isExamActive || state.isDisqualified) return;

        state.isExamActive = false;
        state.isDisqualified = true;
        state.disqualificationReason = reason;
        state.disqualificationTime = new Date().toLocaleString('es-VE');

        if (state.timerIntervalId) {
            clearInterval(state.timerIntervalId);
        }
        removeExamSecurityWatchers();
        closeSubmitConfirmModal();
        exitFullscreenSafely();

        const disqData = {
            student: Object.assign({}, state.student),
            reason: reason,
            timestamp: state.disqualificationTime,
            score: 1.0
        };

        localStorage.setItem(STORAGE_KEYS.disqualified, JSON.stringify(disqData));
        localStorage.removeItem(STORAGE_KEYS.activeExam);

        showDisqualificationScreen(disqData);
    }

    function showDisqualificationScreen(disqData) {
        if (disqData.student) {
            state.student = Object.assign({}, state.student, disqData.student);
        }

        const fullName = `${state.student.nombre || ''} ${state.student.apellido || ''}`.trim() || '--';
        dom.disqStudentName.textContent = fullName;
        dom.disqStudentCedula.textContent = state.student.cedula || '--';
        dom.disqStudentEmail.textContent = state.student.email || '--';
        dom.disqTimestamp.textContent = disqData.timestamp || '--';

        if (dom.disqReasonText && disqData.reason) {
            dom.disqReasonText.textContent = `${disqData.reason} Por normativa de la cátedra de Ecosonografía Diagnóstica, la evaluación queda anulada y descalificada de forma inmediata.`;
        }

        updateReentryBoxState(dom.disqReentryBox, dom.disqReentryKeyInput, dom.btnDisqReentryUnlock, dom.disqReentryError);
        switchStep('disqualified');
    }

    function updateReentryBoxState(boxEl, inputEl, btnEl, errorEl) {
        if (!boxEl) return;
        if (errorEl) {
            errorEl.style.display = 'none';
            errorEl.textContent = '';
        }
        if (isKeyConsumed(EXAM_CONFIG.retryKey)) {
            if (inputEl) inputEl.disabled = true;
            if (btnEl) btnEl.disabled = true;
            if (errorEl) {
                errorEl.textContent = 'La clave de reingreso autorizado ya fue utilizada en este equipo. No quedan intentos adicionales.';
                errorEl.style.display = 'block';
            }
        } else {
            if (inputEl) {
                inputEl.disabled = false;
                inputEl.value = '';
            }
            if (btnEl) btnEl.disabled = false;
        }
    }

    function setupAntiCheatGlobalGuards() {
        document.addEventListener('contextmenu', (e) => {
            if (state.isExamActive) {
                e.preventDefault();
            }
        });

        document.addEventListener('keydown', (e) => {
            if (!state.isExamActive) return;

            const k = (e.key || '').toLowerCase();

            // Bloquear DevTools, ver código fuente, recarga, impresión y nuevas pestañas
            if (
                e.key === 'F12' ||
                e.key === 'F5' ||
                (e.ctrlKey && e.shiftKey && (k === 'i' || k === 'j' || k === 'c' || k === 'r')) ||
                (e.ctrlKey && (k === 'u' || k === 'r' || k === 't' || k === 'n' || k === 'w' || k === 'p'))
            ) {
                e.preventDefault();
            }

            // Bloquear copiar, cortar, pegar y seleccionar todo
            if (e.ctrlKey && (k === 'c' || k === 'v' || k === 'x' || k === 'a')) {
                e.preventDefault();
            }
        });
    }

    // =========================================================================
    // ENTREGA, CALIFICACIÓN Y CONSTANCIA (ESCALA 1 AL 10)
    // =========================================================================
    function openSubmitConfirmModal() {
        const answeredCount = Object.keys(state.answers).length;
        const total = EXAM_QUESTIONS.length;
        const unanswered = total - answeredCount;
        const ptsPerQ = (EXAM_CONFIG.totalPoints / total).toFixed(2);

        dom.modalAnsweredCount.textContent = answeredCount;
        dom.modalTotalCount.textContent = total;

        if (unanswered > 0) {
            dom.modalUnansweredWarning.textContent = `Aviso: Aún tiene ${unanswered} pregunta(s) sin responder. Cada respuesta correcta pondera ${ptsPerQ} puntos (1/3 pto). Las omitidas sumarán 0 puntos.`;
        } else {
            dom.modalUnansweredWarning.textContent = `Ha contestado las ${total} preguntas del examen.`;
        }

        dom.submitConfirmModal.classList.add('active');
    }

    function closeSubmitConfirmModal() {
        if (dom.submitConfirmModal) {
            dom.submitConfirmModal.classList.remove('active');
        }
    }

    function finalizeAndScoreExam() {
        closeSubmitConfirmModal();

        state.isExamActive = false;
        if (state.timerIntervalId) {
            clearInterval(state.timerIntervalId);
        }
        removeExamSecurityWatchers();
        exitFullscreenSafely();

        state.student.submitTime = new Date().toLocaleString('es-VE');

        let correctCount = 0;
        const reviewDetails = [];
        const totalQuestions = EXAM_QUESTIONS.length;
        const pointsPerQuestion = EXAM_CONFIG.totalPoints / totalQuestions;

        EXAM_QUESTIONS.forEach((q, idx) => {
            const studentSelected = state.answers[q.id] || null;
            const isCorrect = studentSelected === q.correctAnswer;
            if (isCorrect) {
                correctCount++;
            }

            const selectedOptObj = q.options.find(o => o.id === studentSelected);
            const correctOptObj = q.options.find(o => o.id === q.correctAnswer);

            reviewDetails.push({
                questionNumber: idx + 1,
                questionId: q.id,
                questionText: q.question,
                studentSelectedId: studentSelected,
                studentSelectedText: selectedOptObj ? `${selectedOptObj.id.toUpperCase()}) ${selectedOptObj.text}` : 'No contestada',
                correctAnswerId: q.correctAnswer,
                correctAnswerText: `${correctOptObj.id.toUpperCase()}) ${correctOptObj.text}`,
                isCorrect: isCorrect,
                pointsEarned: isCorrect ? pointsPerQuestion : 0
            });
        });

        const rawScore = (correctCount * EXAM_CONFIG.totalPoints) / totalQuestions;
        const finalScore = Math.max(1.0, rawScore);
        const percentage = Math.round((correctCount / totalQuestions) * 100);
        const isApproved = finalScore >= EXAM_CONFIG.minPassingScore;
        const statusText = isApproved ? 'APROBADO' : 'REPROBADO';

        const resultsData = {
            examTitle: EXAM_CONFIG.title,
            student: Object.assign({}, state.student),
            correctCount: correctCount,
            totalQuestions: totalQuestions,
            score: finalScore.toFixed(1),
            percentage: percentage,
            statusText: statusText,
            isApproved: isApproved,
            reviewDetails: reviewDetails,
            submitDate: state.student.submitTime
        };

        localStorage.setItem(STORAGE_KEYS.results, JSON.stringify(resultsData));
        localStorage.removeItem(STORAGE_KEYS.activeExam);

        showResultsScreen(resultsData);
    }

    function showResultsScreen(data) {
        if (data.student) {
            state.student = Object.assign({}, state.student, data.student);
        }

        const fullName = `${state.student.nombre || ''} ${state.student.apellido || ''}`.trim() || '--';
        const cedula = state.student.cedula || '--';

        dom.resStudentName.textContent = fullName;
        dom.resStudentCedula.textContent = cedula;
        dom.resStudentEmail.textContent = state.student.email || '--';
        dom.resSubmitDate.textContent = data.submitDate || '--';

        dom.sigStudentName.textContent = fullName;
        dom.sigStudentCedula.textContent = cedula;

        if (dom.resConstanciaStatement) {
            dom.resConstanciaStatement.textContent =
                `Por medio de la presente se hace constar que el(la) residente ${fullName}, titular de la Cédula de Identidad ${cedula}, presentó la evaluación correspondiente a ${EXAM_CONFIG.title}, obteniendo la calificación definitiva de:`;
        }

        dom.resFinalScore.textContent = `${data.score} / ${EXAM_CONFIG.totalPoints} PUNTOS`;
        dom.resPercentage.textContent = `${data.correctCount} de ${data.totalQuestions} respuestas correctas (${data.percentage}% de aciertos)`;
        dom.resFinalStatus.textContent = data.statusText;

        // Mostrar ÚNICAMENTE las preguntas en las que se equivocó (o dejó sin contestar)
        const wrongItems = (data.reviewDetails || []).filter(item => !item.isCorrect);
        dom.resultsBreakdownContainer.innerHTML = '';

        if (wrongItems.length === 0) {
            const noErrors = document.createElement('div');
            noErrors.className = 'no-errors-box';
            noErrors.textContent = `¡Excelente! No registró respuestas incorrectas (${data.totalQuestions} de ${data.totalQuestions} preguntas correctas).`;
            dom.resultsBreakdownContainer.appendChild(noErrors);
        } else {
            wrongItems.forEach((item, idx) => {
                const qNum = item.questionNumber || item.questionId || (idx + 1);
                const itemBox = document.createElement('div');
                itemBox.className = 'review-item';

                const header = document.createElement('div');
                header.className = 'review-header';

                const qTitleSpan = document.createElement('span');
                qTitleSpan.textContent = `Pregunta ${qNum}: ${item.questionText}`;

                const qScoreSpan = document.createElement('span');
                qScoreSpan.className = 'review-status-wrong';
                qScoreSpan.textContent = '✖ INCORRECTA';

                header.appendChild(qTitleSpan);
                header.appendChild(qScoreSpan);
                itemBox.appendChild(header);

                const userAns = document.createElement('div');
                userAns.className = 'review-answer-row';
                const userLabel = document.createElement('strong');
                userLabel.textContent = 'Su respuesta: ';
                userAns.appendChild(userLabel);
                userAns.appendChild(document.createTextNode(item.studentSelectedText));
                itemBox.appendChild(userAns);

                const correctAns = document.createElement('div');
                correctAns.className = 'review-answer-row';
                const correctLabel = document.createElement('strong');
                correctLabel.textContent = 'Respuesta correcta: ';
                correctAns.appendChild(correctLabel);
                correctAns.appendChild(document.createTextNode(item.correctAnswerText));
                itemBox.appendChild(correctAns);

                dom.resultsBreakdownContainer.appendChild(itemBox);
            });
        }

        updateReentryBoxState(dom.resReentryBox, dom.resReentryKeyInput, dom.btnResReentryUnlock, dom.resReentryError);
        switchStep('results');
    }

    // =========================================================================
    // EXPORTACIÓN DIRECTA A PDF CON FALLBACK NATIVO
    // =========================================================================
    function buildSafeFileToken(value, fallback) {
        const cleaned = String(value || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-zA-Z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '');
        return cleaned || fallback;
    }

    function exportElementToPdf({ elementId, buttonEl, filename, avoidSelectors }) {
        const element = document.getElementById(elementId);
        if (!element) return;

        const originalText = buttonEl ? buttonEl.textContent : '';
        if (buttonEl) {
            buttonEl.disabled = true;
            buttonEl.textContent = 'Generando archivo PDF...';
        }

        const restoreButton = () => {
            if (buttonEl) {
                buttonEl.disabled = false;
                buttonEl.textContent = originalText;
            }
        };

        window.scrollTo(0, 0);

        setTimeout(() => {
            try {
                if (window.html2pdf) {
                    const opt = {
                        margin: [10, 10, 10, 10],
                        filename: filename,
                        image: { type: 'jpeg', quality: 0.98 },
                        html2canvas: {
                            scale: 2,
                            backgroundColor: '#ffffff',
                            scrollY: 0,
                            scrollX: 0,
                            useCORS: true
                        },
                        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
                        pagebreak: {
                            mode: ['css', 'legacy'],
                            avoid: avoidSelectors
                        }
                    };

                    window.html2pdf().set(opt).from(element).save().then(() => {
                        restoreButton();
                    }).catch(err => {
                        console.warn('html2pdf falló, utilizando impresión/guardado nativo:', err);
                        restoreButton();
                        window.print();
                    });
                } else {
                    restoreButton();
                    window.print();
                }
            } catch (e) {
                console.warn('Excepción al exportar PDF:', e);
                restoreButton();
                window.print();
            }
        }, 60);
    }

    function downloadResultsPdf() {
        const nameToken = buildSafeFileToken(`${state.student.nombre}_${state.student.apellido}`, 'Residente');
        const cedulaToken = buildSafeFileToken(state.student.cedula, 'CI');
        exportElementToPdf({
            elementId: 'actaOfficialDocument',
            buttonEl: dom.btnDownloadPdf,
            filename: `Constancia_Ecosonografia_${nameToken}_${cedulaToken}.pdf`,
            avoidSelectors: ['.review-item', '.summary-score-box', '.signatures-container', '.audit-table', '.acta-header', '.no-errors-box']
        });
    }

    function downloadDisqualificationPdf() {
        const nameToken = buildSafeFileToken(`${state.student.nombre}_${state.student.apellido}`, 'Residente');
        const cedulaToken = buildSafeFileToken(state.student.cedula, 'CI');
        exportElementToPdf({
            elementId: 'disqOfficialDocument',
            buttonEl: dom.btnDownloadDisqPdf,
            filename: `Acta_Descalificacion_Ecosonografia_${nameToken}_${cedulaToken}.pdf`,
            avoidSelectors: ['.audit-table', '.disqualification-reason']
        });
    }

    document.addEventListener('DOMContentLoaded', init);

})();
