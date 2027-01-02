import 'dart:async';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../agent_dialog_panel.dart';
import '../build_counts.dart';
import '../code_page.dart';
import '../console_overview.dart';
import '../console_switcher.dart';
import '../core/widgets/dock_mark.dart';
import '../dock_client.dart';
import '../features/console/ask_panel.dart';
import '../features/console/command_menu.dart';
import '../features/console/attachment_controller.dart';
import '../features/console/command_target.dart';
import '../features/console/composer_controller.dart';
import '../features/console/console_commands.dart';
import '../features/console/console_composer.dart';
import '../features/console/console_more_menu.dart';
import '../features/console/console_sheets.dart';
import '../features/console/console_terminal_pane.dart';
import '../features/console/console_title.dart';
import '../features/console/console_view_sheets.dart';
import '../features/console/console_workspace.dart';
import '../features/console/low_usage_card.dart';
import '../features/console/prompt_suggestion_chip.dart';
import '../features/console/switch_cover.dart';
import '../features/goals/goal_bar.dart';
import '../features/goals/goal_panel.dart';
import '../features/previews/chat_preview.dart';
import '../features/previews/chat_preview_card.dart';
import '../features/previews/chat_preview_page.dart';
import '../features/schedules/schedule.dart' show scheduleCounts;
import '../pair_page.dart';
import '../projects_page.dart';
import '../settings_page.dart';
import '../usage_page.dart';
import '../terminal_keys.dart';
import '../worker_mark.dart';
import 'home_chrome.dart';
import '../update_panel.dart';

/// Composes pages and console controllers. Drafts, transport, command guards
/// and terminal lifetimes belong to their feature services.
class DockHome extends StatefulWidget {
  const DockHome({super.key, required this.client});
  final DockClient client;
  @override
  State<DockHome> createState() => _DockHomeState();
}

class _DockHomeState extends State<DockHome> with WidgetsBindingObserver {
  DockClient get c => widget.client;
  int page = HomePages.console;

  /// Consoles that show something else for now, such as their terminal. The
  /// choice for all consoles is under Text & display.
  final viewForNow = <String?, ConsoleView>{};
  ConsoleView get consoleView =>
      viewForNow[c.selected] ??
      ConsoleView.values.asNameMap()[c.consoleView] ??
      ConsoleView.chat;
  bool get fitWidth => consoleView == ConsoleView.grid;
  void showForNow(ConsoleView view) =>
      setState(() => viewForNow[c.selected] = view);
  bool showConsoleOverview = false,
      terminalKeyboard = false;

  /// xterm asks for focus on touch-down, before it can tell a scroll. Typing
  /// goes through the message box and the terminal keys.
  final terminalFocus = FocusNode(canRequestFocus: false, skipTraversal: true);
  late final ComposerController composer;
  late final AttachmentController attachments;
  late final ConsoleSheets sheets;
  late final ConsoleCommands commands;
  late final Listenable changes;
  final closedLimits = <String>{};

  bool get onConsolePage => mounted && page == HomePages.console;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(AppUpdates.instance.checkQuietly());
    composer = ComposerController(c);
    attachments = AttachmentController(
      c,
      composer,
      onConsolePage: () => onConsolePage,
    );
    sheets = ConsoleSheets(
      client: c,
      composer: composer,
      releaseInput: releaseInput,
      onConsolePage: () => onConsolePage,
    );
    commands = ConsoleCommands(
      client: c,
      run: run,
      releaseInput: releaseInput,
      onConsolePage: () => onConsolePage,
    );
    changes = Listenable.merge([c, attachments]);
    c.addListener(syncProjectAccess);
    c.openedSignal.addListener(showOpened);
    attachments.watchScreenshots(() {
      Future<void>.delayed(const Duration(seconds: 2), () {
        if (mounted) unawaited(attachments.checkLatestImage(run));
      });
    });
    unawaited(attachments.checkLatestImage(run));
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    c.removeListener(syncProjectAccess);
    c.openedSignal.removeListener(showOpened);
    attachments.dispose();
    composer.dispose();
    terminalFocus.dispose();
    super.dispose();
  }

  void releaseInput() {
    composer.focus.unfocus();
  }

  /// Docks the full terminal keyboard in place of the message box.
  void openTerminalKeyboard() {
    if (c.selectedSession?.taskId != null) return;
    releaseInput();
    setState(() => terminalKeyboard = true);
  }

  void closeTerminalKeyboard({bool focusButton = true}) {
    if (!terminalKeyboard) return;
    setState(() => terminalKeyboard = false);
    // The close control is gone; its successor is the button that reopens it.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (focusButton && mounted && composer.keyboardButton.context != null) {
        composer.keyboardButton.requestFocus();
      }
    });
  }

  /// Back to the message box with the phone keyboard showing, for example to
  /// type an answer the CLI is waiting for.
  void showMessageBox() {
    setState(() => terminalKeyboard = false);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      composer.focus.requestFocus();
      unawaited(
        SystemChannels.textInput
            .invokeMethod<void>('TextInput.show')
            .catchError((_) {}),
      );
    });
  }

  void syncProjectAccess() {
    if (!mounted || page != HomePages.projects || canReadProjects(c)) return;
    setState(() => page = HomePages.console);
    unawaited(run(() => c.setStreaming(true)));
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      c.setForeground(true);
      unawaited(attachments.checkLatestImage(run));
      unawaited(AppUpdates.instance.checkQuietly());
    }
    if ([
      AppLifecycleState.paused,
      AppLifecycleState.hidden,
      AppLifecycleState.detached,
    ].contains(state)) {
      unawaited(c.drafts.flush());
      c.setForeground(false);
    }
  }

  Future<void> run(Future<dynamic> Function() action) async {
    try {
      await action();
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            error is PlatformException
                ? error.message ?? 'This action is unavailable.'
                : error.toString().replaceFirst('Bad state: ', ''),
          ),
        ),
      );
    }
  }

  void selectPage(int value) {
    if (![
      HomePages.console,
      HomePages.usage,
      HomePages.settings,
      if (canReadProjects(c)) HomePages.projects,
    ].contains(value)) {
      value = canReadProjects(c) ? HomePages.projects : HomePages.console;
    }
    releaseInput();
    setState(() {
      page = value;
      terminalKeyboard = false;
    });
    unawaited(run(() => c.setStreaming(page == HomePages.console)));
  }

  /// The console of a tapped notification comes before whatever was open. A
  /// tap on several together shows the list of consoles.
  void showOpened() {
    if (!mounted) return;
    Navigator.of(context).popUntil((route) => route.isFirst);
    showConsoleOverview = c.openedAll;
    selectPage(HomePages.console);
  }

  void selectConsole(String id) {
    releaseInput();
    closeTerminalKeyboard(focusButton: false);
    if (id == ConsoleSwitcher.allConsoles) {
      if (MediaQuery.sizeOf(context).shortestSide < 600) {
        setState(() => showConsoleOverview = true);
      }
    } else if (id == '+') {
      unawaited(newConsole());
    } else if (c.sessions.any((session) => session['id'] == id)) {
      setState(() => showConsoleOverview = false);
      unawaited(run(() => c.select(id)));
    }
  }

  Future<void> newConsole([String? projectId]) => commands.create(
    context,
    projectId: projectId,
    onCreated: (id, chooseModel) async {
      setState(() {
        page = HomePages.console;
        showConsoleOverview = false;
      });
      await c.select(id);
      if (chooseModel && mounted) await sheets.liveControls(context, 'Model');
    },
  );

  void changeModel(Map<String, dynamic> session, String action) {
    final command = modelCommand(session);
    unawaited(
      command == null
          ? sheets.liveControls(context, action)
          : commands.openModelList(
              context,
              session,
              command,
              onOpened: () {
                showForNow(ConsoleView.grid);
                openTerminalKeyboard();
              },
            ),
    );
  }

  void continueElsewhere(LaunchTarget target) => unawaited(
    commands.continueElsewhere(
      context,
      target,
      onOpened: (id) => unawaited(run(() => c.select(id))),
    ),
  );

  void waitForLimit(LaunchTarget target, String method) =>
      unawaited(run(() => c.request(method, target.identity)));

  void consoleAction(String action, Map<String, dynamic> session) {
    switch (action) {
      case 'copy':
        unawaited(sheets.copy(context));
      case 'links':
        unawaited(sheets.links(context, session));
      case 'chat':
        showForNow(ConsoleView.chat);
      case 'terminal':
        showForNow(ConsoleView.wrap);
      case 'clear-view':
        c.clearSelectedView();
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(const SnackBar(content: Text('Mobile history cleared')));
      case 'previews':
        final latest = ChatPreview.ofChat(c, session['consoleKey']).firstOrNull;
        if (latest != null) unawaited(showChatPreview(context, c, latest.id));
      case 'files':
        unawaited(sheets.pickFile(context));
      case 'image':
        unawaited(attachments.pickImage(run));
      case 'close':
        unawaited(commands.close(context, session));
    }
  }

  void openCode(LaunchTarget target) {
    Navigator.of(context)
        .push(
          MaterialPageRoute<void>(
            builder: (_) => CodePage(client: c, consoleId: target.id),
          ),
        )
        .then((_) {
          if (mounted) composer.reloadDraft();
        });
  }

  void viewOptions(Map<String, dynamic> session) {
    unawaited(
      showConsoleViewOptions(
        context,
        onDisplay: () => showDisplaySettings(
          context,
          c,
          view: () => consoleView,
          onView: (value) {
            setState(viewForNow.clear);
            run(() => c.setConsoleView(value.name));
          },
          chatAvailable: ConsoleTerminalPane.chatAvailable(c, session),
          run: run,
        ),
        onStyle: () => showAppearanceSettings(context, c),
        onCopy: () => sheets.copy(context),
        onLinks: () => sheets.links(context, session),
        onClearHistory: () => consoleAction('clear-view', session),
      ),
    );
  }

  Future<void> offerAlerts() async {
    if (!mounted || c.stayConnected) return;
    final enable = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Turn on alerts?'),
        content: const Text(
          'Get a notification when a console is ready or needs you. Your phone stays connected to this PC, which uses extra battery. Change this later in Settings → Notifications.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Not now'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Turn on'),
          ),
        ],
      ),
    );
    if (enable == true) await run(() => c.setStayConnected(true));
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: changes,
    builder: (context, _) {
      BuildCounts.hit('shell');
      if (c.pairing == null) return PairPage(client: c);
      if (c.offerAlerts && c.connected) {
        c.offerAlerts = false;
        WidgetsBinding.instance.addPostFrameCallback((_) => offerAlerts());
      }
      final current = c.sessions
          .where((session) => session['id'] == c.selected)
          .firstOrNull;
      final tablet = MediaQuery.sizeOf(context).shortestSide >= 600;
      final overviewShown = !tablet && (showConsoleOverview || current == null);
      // A message at the bottom leaves the box free in which the person writes.
      final theme = Theme.of(context);
      final box =
          MediaQuery.textScalerOf(context).scale(22.4) +
          (current != null && showsModelRow(context, current) ? 88 : 44);
      return Theme(
        data: page != HomePages.console || overviewShown
            ? theme
            : theme.copyWith(
                snackBarTheme: theme.snackBarTheme.copyWith(
                  insetPadding: EdgeInsets.fromLTRB(16, 4, 16, box),
                ),
              ),
        child: Scaffold(
          appBar: AppBar(
            leadingWidth: 34,
            titleSpacing: 8,
            toolbarHeight: max(
              56,
              MediaQuery.textScalerOf(context).scale(18) + 26,
            ),
            leading: Padding(
              padding: const EdgeInsets.all(6),
              child:
                  page != HomePages.console || overviewShown || current == null
                  ? const DockMark()
                  : SessionMark(current, size: 24),
            ),
            title: page == HomePages.console
                ? ConsoleTitle(
                    client: c,
                    current: current,
                    overviewShown: overviewShown,
                    onOpened: releaseInput,
                    onSelected: selectConsole,
                  )
                : HomePageTitle(page: page),
            actions: [
              if (c.supports('tasks.actions') ||
                  (c.state['tasks'] as List? ?? const []).isNotEmpty)
                TasksButton(client: c),
              // Previews and Reconnect are in this menu on every other page.
              if (page != HomePages.settings) ConsoleMoreMenu(
                client: c,
                consoleItems: page == HomePages.console && !overviewShown,
                current: overviewShown ? null : current,
                chatShown: () => consoleView == ConsoleView.chat,
                onOpened: releaseInput,
                onCode: openCode,
                onManage: (action, target) =>
                    commands.manage(context, action, target),
                onSwitchAccount: (target, account) => commands.switchAccount(
                  context,
                  target,
                  account,
                  onSetup: (id) => unawaited(run(() => c.select(id))),
                ),
                onContinue: continueElsewhere,
                onWait: waitForLimit,
                onApp: () => showAppOptions(context, c, run),
                onView: viewOptions,
                onConsoleAction: consoleAction,
              ),
            ],
          ),
          body: SafeArea(
            top: false,
            child: Column(
              children: [
                if (!c.connected)
                  DisconnectedBanner(
                    client: c,
                    onRetry: () => run(c.reconnect),
                  ),
                if (c.state['imageJobsRunning'] == true && c.connected)
                  ImageJobsChip(client: c),
                Expanded(
                  child: page == HomePages.console
                      ? AnimatedBuilder(
                          animation: composer,
                          builder: (context, _) =>
                              workspace(current, tablet, overviewShown),
                        )
                      : page == HomePages.projects
                      ? ProjectsPage(
                          client: c,
                          onNewConsole: newConsole,
                          onConsoleSelected: () {
                            setState(() {
                              page = HomePages.console;
                              showConsoleOverview = false;
                            });
                            unawaited(run(() => c.setStreaming(true)));
                          },
                        )
                      : page == HomePages.usage
                      ? UsagePage(client: c)
                      : SettingsPage(client: c),
                ),
              ],
            ),
          ),
          bottomNavigationBar:
              MediaQuery.viewInsetsOf(context).bottom > 0 ||
                  (terminalKeyboard && page == HomePages.console)
              ? null
              : HomeNavigationBar(
                  page: page,
                  projectAccess: canReadProjects(c),
                  waiting: scheduleCounts(c).attention,
                  onPage: selectPage,
                ),
        ),
      );
    },
  );

  Widget workspace(
    Map<String, dynamic>? current,
    bool tablet,
    bool overviewShown,
  ) => ConsoleWorkspace(
    key: const ValueKey('console-workspace'),
    tablet: tablet,
    overviewShown: overviewShown,
    terminal: terminal(current),
    overview: ConsoleOverview(
      client: c,
      active: tablet || overviewShown,
      onNewConsole: newConsole,
      onSelected: selectConsole,
    ),
  );

  Widget terminal(Map<String, dynamic>? session) {
    if (session == null) {
      return EmptyConsolePane(client: c, onNewConsole: newConsole);
    }
    final showModel = showsModelRow(context, session);
    // Asked here, because the page below ends above the keyboard and knows
    // nothing of it.
    final typing = MediaQuery.viewInsetsOf(context).bottom > 0;
    return LayoutBuilder(
      builder: (context, constraints) => SingleChildScrollView(
        child: SizedBox(
          height: max(
            constraints.maxHeight,
            160 + MediaQuery.textScalerOf(context).scale(32),
          ),
          child: Column(
            children: [
              if (!SwitchCover.shownFor(session))
                GoalBar(client: c, session: session, run: run),
              // A question takes what the message box leaves, at most.
              Expanded(
                child: LayoutBuilder(
                  builder: (context, room) => Stack(
                    fit: StackFit.expand,
                    children: [
                      Column(
                        children: [
                          Expanded(
                            // Beside a long question and the keyboard, a strip of
                            // the console is too low to show anything.
                            child: LayoutBuilder(
                              builder: (context, rest) => Offstage(
                                offstage: rest.maxHeight < 64,
                                child: ConsoleTerminalPane(
                                  client: c,
                                  session: session,
                                  view: c.screen,
                                  playOpening: c.claimConsoleOpening(
                                    session['id'] as String,
                                  ),
                                  draftKey: composer.draftKey,
                                  fitWidth: fitWidth,
                                  chat: consoleView == ConsoleView.chat,
                                  onShowTerminal: () =>
                                      showForNow(ConsoleView.wrap),
                                  focusNode: terminalFocus,
                                  onPointerDown: () {
                                    releaseInput();
                                    if ([
                                      'ready',
                                      'attention',
                                    ].contains(session['state'])) {
                                      unawaited(run(c.acknowledge));
                                    }
                                  },
                                ),
                              ),
                            ),
                          ),
                          if (!SwitchCover.shownFor(session))
                            ConstrainedBox(
                              constraints: BoxConstraints(
                                maxHeight: room.maxHeight,
                              ),
                              child: GoalPanel(
                                client: c,
                                session: session,
                                run: run,
                              ),
                            ),
                          if (!SwitchCover.shownFor(session))
                            ConstrainedBox(
                              constraints: BoxConstraints(
                                maxHeight: room.maxHeight,
                              ),
                              child: AskPanel(
                                client: c,
                                session: session,
                                composer: composer,
                                onTypeAnswer: showMessageBox,
                              ),
                            ),
                          if (!SwitchCover.shownFor(session))
                            ConstrainedBox(
                              constraints: BoxConstraints(
                                maxHeight: room.maxHeight,
                              ),
                              child: AgentDialogPanel(
                                client: c,
                                onTerminalKeys: openTerminalKeyboard,
                                onTypeAnswer: showMessageBox,
                              ),
                            ),
                        ],
                      ),
                      // Over the chat, which keeps its size and place.
                      if (!terminalKeyboard &&
                          !SwitchCover.shownFor(session) &&
                          session['taskId'] == null &&
                          !composer.asksGoal)
                        Positioned(
                          left: 0,
                          right: 0,
                          bottom: 0,
                          child: CommandMenu(
                            client: c,
                            session: session,
                            composer: composer,
                            room: room.maxHeight,
                          ),
                        ),
                    ],
                  ),
                ),
              ),
              if (!SwitchCover.shownFor(session)) ...[
                ChatPreviewCard(client: c, session: session, run: run),
                if (!typing && !terminalKeyboard)
                  LowUsageCard(
                    client: c,
                    session: session,
                    closed: closedLimits,
                    onModel: () => changeModel(session, 'Model'),
                    onSwitch: (target, account) => commands.switchAccount(
                      context,
                      target,
                      account,
                      onSetup: (id) => unawaited(run(() => c.select(id))),
                    ),
                    onContinue: continueElsewhere,
                    onWait: waitForLimit,
                  ),
              ],
              if (terminalKeyboard)
                TerminalKeys(
                  key: const ValueKey('terminal-keys'),
                  client: c,
                  onClose: closeTerminalKeyboard,
                  onMessageBox: showMessageBox,
                )
              else ...[
                if (!SwitchCover.shownFor(session))
                  PromptSuggestionChip(client: c, composer: composer, run: run),
                ConsoleChatPanel(
                  client: c,
                  session: session,
                  composer: composer,
                  attachments: attachments,
                  chatShown:
                      consoleView == ConsoleView.chat &&
                      ConsoleTerminalPane.chatAvailable(c, session),
                  showModel: showModel,
                  onLiveControls: (action) => changeModel(session, action),
                  onTerminalKeys: openTerminalKeyboard,
                  onAttach: (action) => consoleAction(action, session),
                  onAttachRecent: () => attachments.attachLatestImage(run),
                  onDictate: () => composer.dictate(run),
                  onSend: () =>
                      composer.send(run, onConsolePage: () => onConsolePage),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
