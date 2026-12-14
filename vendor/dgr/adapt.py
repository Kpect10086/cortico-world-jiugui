from pathlib import Path
def edit(f,*pairs):
 p=Path("bridge/Dgr.Ue5Probe")/f
 s=p.read_text(encoding='utf-8-sig')
 for a,b in pairs:
  assert s.count(a)==1,(a,s.count(a))
  s=s.replace(a,b)
 p.write_text(s,encoding='utf-8', newline='\n')
edit('Ue5MemoryReader.cs',
 ('internal TableState? SolverTable { get; init; }','''internal TableState? SolverTable { get; init; }
        internal IReadOnlyList<SolverAction> AllPlayerActions { get; init; } = Array.Empty<SolverAction>();'''),
 ('private IReadOnlyList<SolverAdviceItem> _cachedSolverTopK', '''private IReadOnlyList<SolverAction> _playerOptions = Array.Empty<SolverAction>();
        private IReadOnlyList<SolverAdviceItem> _cachedSolverTopK'''),
 ('_cachedSolverSeat = currentActor.ToProtocolId();','''_cachedSolverSeat = currentActor.ToProtocolId();
                    _playerOptions = currentActor == Seat.Player ? report.AllLegalActions : Array.Empty<SolverAction>();'''),
 (') { SolverTable = tableState };',''') { SolverTable = tableState, AllPlayerActions = canSolveTrickAndDrink && currentActor == Seat.Player ?
                    _playerOptions : Array.Empty<SolverAction>() };'''))
edit('Actuator/InProcessNativeSupervisor.cs',
 ('bool topIsClickableTrick =','''// Advice ranks options. It must never hide legal player choices outside the top three.
                foreach (var action in snap.AllPlayerActions)
                {
                    if (!action.ActionId.StartsWith("trick:", StringComparison.OrdinalIgnoreCase) || !seen.Add(action.ActionId)) continue;
                    ParseTrickAction(action.ActionId, out string rid, out int? sid, out _);
                    if (ResolveHandCardWidgetClickPtr(handles.HandCardWidgets, rid, sid) != 0 ||
                       (handles.HandCardWidgets == null && ResolveSkillCardActorPtr(handles.SkillCardActors, rid, sid) != 0))
                        clickableTrickOpts.Add(new LegalActionOption(action.ActionId, action.LabelZh));
                }

                bool topIsClickableTrick ='''),
 ('// Priority 1: EndingRoutePlanner explicit','''// Return door is normal navigation. Never request loot radar, hidden location or reward.
                if (!exp.IsWinSearch && activeSet?.Contains(15) == true)
                    TryAddSpot(15, "楼梯上方的门·返回吧台");
                // Priority 1: EndingRoutePlanner explicit'''),
 ('return ExecuteNativeDecision(prevStatus, snap, handles, now, ctx, targetActionId);','''if (!ctx.LegalActions.Any(option => option.ActionId == targetActionId))
            {
                ClearPendingDecision();
                return BuildTickOutput(prevStatus, highPriority: false);
            }
            return ExecuteNativeDecision(prevStatus, snap, handles, now, ctx, targetActionId);'''))
edit('BridgeSession.cs',
 ('heartbeatDue = (DateTime.UtcNow', 'heartbeatDue = tickOut.NewDecisionRequest != null || (DateTime.UtcNow'),
 ('knownEffectiveProof = cp.KnownEffectiveProof,','''knownEffectiveProof = cp.KnownEffectiveProof,
                            // Only already opened cups in the player's own public table can have a detail.
                            openedWine = !cp.Consumed && cp.KnowledgeSource == CupKnowledgeSource.Revealed &&
                                snap.SolverTable?.Cups.FirstOrDefault(c => c.SlotIndex == cp.SlotIndex && !c.Consumed)?.DrinkId is int knownId
                                    ? GameCatalog.FindDrink(knownId)?.NameZh : null,'''),
 ('sceneLabel = snap.SceneLabel,','''sceneLabel = snap.SceneLabel,
                    playerBusted = snap.PlayerBusted,
                    femmeBusted = snap.FemmeBusted,
                    mustDrink = snap.ForcedDrinksRemaining,
                    forceOpponent = snap.PendingOpponentForcedDrinks,
                    redirected = snap.PlayerRedirectGainToOpponent,
                    halved = snap.PlayerHalvePositiveGain,'''),
 ('modVersion = _inProcessNativeMode ? NativeModVersion :', 'modVersion = _inProcessNativeMode ? NativeModVersion + "-jiugui1" :'))
edit('Ue5MemoryReader.cs',
 ('if (isEventScene && searchModeActive)','if (searchModeActive && (isEventScene || currentTurn == 0))'))
edit('Actuator/InProcessNativeSupervisor.cs',
 ('if (snap.UiFocus is { DialogueVisible: true, ChoiceCount: 0, DialogueRequestId: > 0 } &&',
  '''// The game can leave a stale dialogue request during a room transition.
                // Player-controlled games advance natural, fully shown lines through the window only.
                if (_config.IsSolverAutopilotMode && snap.UiFocus is { DialogueVisible: true, ChoiceCount: 0, DialogueRequestId: > 0 } &&'''),
 ('if (!exp.IsWinSearch && activeSet?.Contains(15) == true)', 'if (activeSet?.Contains(15) == true && (!exp.IsWinSearch || !activeSet.Contains(13)))'))
edit('BridgeSession.cs',
 ('NativeModVersion + "-jiugui1"', 'NativeModVersion + "-jiugui2"'),
 ('playerBusted = snap.PlayerBusted,','''playerBusted = snap.PlayerBusted,
                    roomBusy = snap.NativeHandles?.IsSearchEventScene == true,
                    roundUi = snap.NativeHandles?.ActiveMainGameStateClass,
                    doorReady = snap.NativeHandles?.ActiveSearchSpotIds?.Contains(15) == true,'''))

edit('Actuator/InProcessNativeSupervisor.cs',
 ('''handles.CurrentInteractingObjectPtr == 0 &&
                snap.UiFocus?.DialogueVisible != true)''',
  '''handles.CurrentInteractingObjectPtr == 0 &&
                (snap.UiFocus?.DialogueVisible != true ||
                 (!exp.IsWinSearch && handles.ActiveSearchSpotIds?.Contains(15) == true &&
                  snap.UiFocus?.DialogueWaitingForNext != true && snap.UiFocus?.ChoiceCount is null or 0)))'''))
edit('BridgeSession.cs',
 ('NativeModVersion + "-jiugui2"', 'NativeModVersion + "-jiugui3"'),
 ('roomBusy = snap.NativeHandles?.IsSearchEventScene == true,','''roomBusy = snap.NativeHandles?.IsSearchEventScene == true,
                    interacting = snap.NativeHandles is { CurrentInteractingObjectPtr: > 0 },'''))

edit('Ue5MemoryReader.cs',
 ('public sealed class Ue5MemoryReader : IDisposable\n    {','''public sealed class Ue5MemoryReader : IDisposable
    {
        // The previous room can remain registered on the very first tray.
        // WB_Choise_C is also used for soul offers, so respect the actual modal.
        internal static bool TableHasFocus(LiveSnapshot scene)
        {
            var ui = scene.UiFocus;
            if (ui == null || scene.Exploration?.ActiveSoulChoice != null || ui.ChoiceCount > 0 ||
                ui.IsDangerSaveResetModal || ui.IsGameMenuOpen || ui.IsSettingConfirmModalOpen ||
                ui.IsDifficultySelectOpen || ui.DialogueWaitingForNext) return false;
            string? top = string.IsNullOrEmpty(ui.ActiveSubWidgetClass) ? ui.ActiveWidgetClass : ui.ActiveSubWidgetClass;
            return top is "WB_Choise_C" or "WB_MainGame_BeforeStart_V2_C" ||
                (ui.ActorSelectionEnabled && ui.SelectedCupSlot is >= 0 and <= 2);
        }
'''),
 ('''if (searchModeActive && (isEventScene || currentTurn == 0))
            {
                return BuildBarExplorationSnapshot(gameLevel, round, coins, playerCap, skillPtrs);
            }''','''bool tableFocused = false;
            if (searchModeActive && (isEventScene || currentTurn == 0))
            {
                var scene = BuildBarExplorationSnapshot(gameLevel, round, coins, playerCap, skillPtrs);
                tableFocused = TableHasFocus(scene);
                if (!tableFocused) return scene;
                // Keep the actual round/turn and re-read the normal table. Never reuse
                // the room's synthetic hand, caps, solver advice or dialogue options.
                isEventScene = false;
            }'''),
 ('bool inMatchNow = !isEventScene && (cups.Count > 0','bool inMatchNow = !isEventScene && (tableFocused || cups.Count > 0'))
edit('Actuator/InProcessNativeSupervisor.cs',
 ('''snap.Exploration is { ActiveSoulChoice: null } exp &&
                handles.SearchModeSubsystemPtr != 0''','''snap.Exploration is { ActiveSoulChoice: null } exp &&
                !Ue5MemoryReader.TableHasFocus(snap) &&
                handles.SearchModeSubsystemPtr != 0'''))
edit('BridgeSession.cs',
 ('NativeModVersion + "-jiugui3"','NativeModVersion + "-jiugui4"'),
 ('doorReady = snap.NativeHandles?.ActiveSearchSpotIds?.Contains(15) == true,','''doorReady = snap.Exploration != null && !Ue5MemoryReader.TableHasFocus(snap) &&
                        snap.NativeHandles?.ActiveSearchSpotIds?.Contains(15) == true,'''))

edit('Ue5MemoryReader.cs',
 ('''internal static bool TableHasFocus(LiveSnapshot scene)
        {
            var ui = scene.UiFocus;
            if (ui == null || scene.Exploration?.ActiveSoulChoice != null || ui.ChoiceCount > 0 ||''',
  '''internal static bool TableHasFocus(LiveSnapshot scene) =>
            scene.Exploration?.ActiveSoulChoice == null && HasTableControl(scene.UiFocus);

        // A room-only scan deliberately has no slot map. The live game can
        // select BP_Glass_C before it publishes a slot or opens a 2D widget.
        internal static bool HasTableControl(UiFocusTelemetry? ui)
        {
            if (ui == null || ui.ChoiceCount > 0 ||'''),
 ('''(ui.ActorSelectionEnabled && ui.SelectedCupSlot is >= 0 and <= 2);''',
  '''(ui.ActorSelectionEnabled && (ui.SelectedActorClass == "BP_Glass_C" || ui.SelectedCupSlot is >= 0 and <= 2));
        }

        internal static bool FirstTrayVisible(UiFocusTelemetry? ui, int cupCount, bool hasOffer, string? ability)
        {
            // Don't infer a table solely from stale alcohol, the round index or the room marker.
            return cupCount > 0 || hasOffer || HasTableControl(ui) ||
                ability?.Contains("SelectGlass", StringComparison.OrdinalIgnoreCase) == true ||
                ability?.Contains("SelectTrickCard", StringComparison.OrdinalIgnoreCase) == true ||
                ability?.Contains("PlayDrinkToBoard", StringComparison.OrdinalIgnoreCase) == true;'''),
 ('if (searchModeActive && (isEventScene || currentTurn == 0))','if (searchModeActive && isEventScene)'),
 ('''if (ruleSuggestion is { CanChange: true } &&''','''// Turn 0 is the first playable tray. Resolve its cup map, deck, and live
            // phase BEFORE falling back to a room left over from the previous scene.
            if (searchModeActive && !tableFocused && currentTurn == 0)
            {
                if (!FirstTrayVisible(uiFocus, cups.Count, rackPreview != null || ruleSuggestion != null,
                        activeAbilities.ActiveMainGameStateClass))
                    return BuildBarExplorationSnapshot(gameLevel, round, coins, playerCap, skillPtrs);
                inMatchNow = true;
            }
            if (ruleSuggestion is { CanChange: true } &&'''))
edit('BridgeSession.cs',
 ('NativeModVersion + "-jiugui4"','NativeModVersion + "-jiugui5"'))
