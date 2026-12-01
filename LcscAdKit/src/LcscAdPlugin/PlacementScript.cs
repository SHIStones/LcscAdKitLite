// LcscAdKit — 放置脚本派发(对齐 iDesign AD 原生 Delphi 脚本)
using System;
using System.IO;
using System.Text;
using DXP;

namespace LcscAdKit
{
    public static class PlacementScript
    {
        public const string SchematicTemplate =
@"Procedure iDesignPlace;
Var Status,IADComponent,IADTarget,IADBoard,IADFootprint,IADIterator,IADPrimitive,IADOriginal,IADUsed,IADSheet;
IADPrefix,IADTemplate : String; IADX,IADY,IADNumber,IADPlaced : Integer;

Procedure IADRefreshLibrary(LibraryPath:String; RegisterLibrary:Boolean);
Var IADLibrary;
Begin
  If LibraryPath = '' Then Exit;
  IADLibrary := Client.GetDocumentByPath(LibraryPath);
  If IADLibrary <> Nil Then Begin
    If Not IADLibrary.DoFileLoad Then Raise('Library reload failed');
  End;
  If RegisterLibrary Then Begin
    IntegratedLibraryManager.UnInstallLibrary(LibraryPath);
    IntegratedLibraryManager.InstallLibrary(LibraryPath);
  End;
End;

Procedure IADRefreshIfOpen(LibraryPath:String);
Var IADLibrary;
Begin
  If LibraryPath = '' Then Exit;
  Try
    IADLibrary := Client.GetDocumentByPath(LibraryPath);
    If (IADLibrary <> Nil) And (Not IADLibrary.Modified) Then IADLibrary.DoFileLoad;
  Except
  End;
End;

Function IADSchematicTarget(CurrentDocument);
Var Workspace,Project,Candidate,Recent,Entry;
    I,SheetCount : Integer;
    SheetPath,OnlySheet : String;
Begin
  Result := Nil;
  If CurrentDocument <> Nil Then
    If CurrentDocument.GetKind = 'SCH' Then Begin Result := CurrentDocument; Exit; End;

  Workspace := GetWorkspace;
  If Workspace = Nil Then Exit;
  Project := Workspace.DM_FocusedProject;
  If Project <> Nil Then
    If LowerCase(ExtractFileExt(Project.DM_ProjectFullPath)) <> '.prjpcb' Then Project := Nil;
  If Project = Nil Then Begin
    For I := 0 To Workspace.DM_ProjectCount - 1 Do Begin
      Candidate := Workspace.DM_Projects(I);
      If LowerCase(ExtractFileExt(Candidate.DM_ProjectFullPath)) = '.prjpcb' Then Begin
        If Project <> Nil Then Exit;
        Project := Candidate;
      End;
    End;
  End;
  If Project = Nil Then Exit;

  Recent := Client.LastActiveDocumentOfType('SCH');
  SheetCount := 0;
  For I := 0 To Project.DM_LogicalDocumentCount - 1 Do Begin
    Entry := Project.DM_LogicalDocuments(I);
    SheetPath := Entry.DM_FullPath;
    If LowerCase(ExtractFileExt(SheetPath)) = '.schdoc' Then Begin
      If Recent <> Nil Then
        If LowerCase(Recent.FileName) = LowerCase(SheetPath) Then Begin Result := Recent; Exit; End;
      Inc(SheetCount);
      OnlySheet := SheetPath;
    End;
  End;
  If SheetCount = 1 Then Result := Client.OpenDocument('SCH', OnlySheet);
End;

Function IADNextDesignator(TargetPath,Prefix : String; Original,Used : TStringList) : Integer;
Var Workspace,Project,Candidate,Entry,Paths,Sheet,Opened,Iterator,Component;
    I,Highest,Number : Integer;
    SheetPath,Name : String;
Begin
  Result := 0;
  Highest := 0;

  Workspace := GetWorkspace;
  Project := Nil;
  If Workspace <> Nil Then Begin
    Project := Workspace.DM_FocusedProject;
    If Project <> Nil Then
      If (Project.DM_ProjectFullPath = 'Free Documents') Or
         (Project.DM_IndexOfSourceDocument(TargetPath) < 0) Then Project := Nil;
    If Project = Nil Then Begin
      For I := 0 To Workspace.DM_ProjectCount - 1 Do Begin
        Candidate := Workspace.DM_Projects(I);
        If Candidate.DM_ProjectFullPath <> 'Free Documents' Then
          If Candidate.DM_IndexOfSourceDocument(TargetPath) >= 0 Then Begin
            Project := Candidate;
            Break;
          End;
      End;
    End;
  End;

  Paths := TStringList.Create;
  Try
    Paths.Add(TargetPath);
    If Project <> Nil Then
      For I := 0 To Project.DM_LogicalDocumentCount - 1 Do Begin
        Entry := Project.DM_LogicalDocuments(I);
        SheetPath := Entry.DM_FullPath;
        If (Entry.DM_DocumentKind = 'SCH') And Not SameText(SheetPath,TargetPath) Then
          Paths.Add(SheetPath);
      End;
    For I := 0 To Paths.Count - 1 Do Begin
      Opened := Nil;
      SheetPath := Paths.Strings[I];
      If I = 0 Then Sheet := SchServer.GetCurrentSchDocument
      Else Begin
        Sheet := SchServer.GetSchDocumentByPath(SheetPath);
        If Sheet = Nil Then Begin
          Opened := Client.GetDocumentByPath(SheetPath);
          If Opened <> Nil Then Exit;
          Opened := Client.OpenDocument('SCH',SheetPath);
          If Opened = Nil Then Exit;
        End;
      End;
      Try
        If Opened <> Nil Then Sheet := SchServer.GetSchDocumentByPath(SheetPath);
        If Sheet = Nil Then Exit;
        Iterator := Sheet.SchIterator_Create;
        Try
          Iterator.AddFilter_ObjectSet(MkSet(eSchComponent));
          Component := Iterator.FirstSchObject;
          While Component <> Nil Do Begin
            If I = 0 Then Original.Add(Component.UniqueId);
            Name := Trim(Component.Designator.Text);
            If SameText(Copy(Name,1,Length(Prefix)),Prefix) Then Begin
              Number := StrToIntDef(Copy(Name,Length(Prefix)+1,Length(Name)),0);
              If Number > 0 Then Used.Add(IntToStr(Number));
              If Number > Highest Then Highest := Number;
            End;
            Component := Iterator.NextSchObject;
          End;
        Finally
          Sheet.SchIterator_Destroy(Iterator);
        End;
      Finally
        If Opened <> Nil Then Client.CloseDocument(Opened);
      End;
    End;
  Finally
    Paths.Free;
  End;
  Result := Highest+1;
End;

Function IADNumberPlacedComponents(Sheet : ISch_Document; Prefix,Template : String;
                                   NextNumber : Integer; Original,Used : TStringList) : Integer;
Var Iterator,Component;
    Name,Suffix,Assigned : String;
    Number,PartNumber,PreviousPart,PackageNumber,RequestedNumber : Integer;
    Changed : Boolean;
Begin
  Result := 0;
  Iterator := Sheet.SchIterator_Create;
  Changed := False;
  PreviousPart := 0;
  PackageNumber := 0;
  RequestedNumber := 0;
  Try
    Iterator.AddFilter_ObjectSet(MkSet(eSchComponent));
    Component := Iterator.FirstSchObject;
    While Component <> Nil Do Begin
      If Original.IndexOf(Component.UniqueId) < 0 Then Begin
        Inc(Result);
        Name := Trim(Component.Designator.Text);
        If SameText(Copy(Name,1,Length(Prefix)),Prefix) And Not SameText(Name,Template) Then Begin
          Number := StrToIntDef(Copy(Name,Length(Prefix)+1,Length(Name)),0);
          If Number >= NextNumber Then NextNumber := Number+1;
        End;
      End;
      Component := Iterator.NextSchObject;
    End;
    Component := Iterator.FirstSchObject;
    While Component <> Nil Do Begin
      If Original.IndexOf(Component.UniqueId) < 0 Then Begin
        Name := Trim(Component.Designator.Text);
        If SameText(Copy(Name,1,Length(Prefix)),Prefix) Then Begin
          Suffix := Copy(Name,Length(Prefix)+1,Length(Name));
          Number := StrToIntDef(Suffix,0);
          If SameText(Name,Template) Then Begin Suffix := '?'; Number := 0; End;
          If (Suffix = '?') Or (Suffix = '') Or (Number > 0) Then Begin
            PartNumber := Component.CurrentPartID;
            If (PackageNumber = 0) Or (PartNumber <= PreviousPart) Or
               ((Number > 0) And (Number <> PackageNumber) And (Number <> RequestedNumber)) Then Begin
              RequestedNumber := Number;
              If (Number > 0) And (Used.IndexOf(IntToStr(Number)) < 0) Then Begin
                PackageNumber := Number;
                Assigned := Name;
              End Else Begin
                PackageNumber := NextNumber;
                Assigned := Prefix+IntToStr(NextNumber);
                Inc(NextNumber);
              End;
              Used.Add(IntToStr(PackageNumber));
            End;
            PreviousPart := PartNumber;
            If Not SameText(Name,Assigned) Then Begin
              If Not Changed Then Begin
                SchServer.ProcessControl.PreProcess(Sheet,'');
                Changed := True;
              End;
              SchServer.RobotManager.SendMessage(Component.I_ObjectAddress,c_BroadCast,SCHM_BeginModify,c_NoEventData);
              Component.Designator.Text := Assigned;
              SchServer.RobotManager.SendMessage(Component.I_ObjectAddress,c_BroadCast,SCHM_EndModify,c_NoEventData);
            End;
          End;
        End;
      End;
      Component := Iterator.NextSchObject;
    End;
  Finally
    Sheet.SchIterator_Destroy(Iterator);
    If Changed Then SchServer.ProcessControl.PostProcess(Sheet,'');
  End;
  If Changed Then Sheet.GraphicallyInvalidate;
End;

Begin
  Status := TStringList.Create;
  Try
    Try
      IADTarget := Nil;
      If Client.CurrentView <> Nil Then IADTarget := Client.CurrentView.OwnerDocument;
      IADTarget := IADSchematicTarget(IADTarget);
      If IADTarget = Nil Then Begin Status.Add('NO_ACTIVE_SCH'); Exit; End;
      Client.ShowDocument(IADTarget);
      Client.BeginDocumentLoad;
      Try
        IADRefreshLibrary('{{SCH_LIB}}',False);
        IADRefreshLibrary('{{PCB_LIB}}',True);
        If ('{{MERGE_SCH_LIB}}' <> '') And Not SameText('{{MERGE_SCH_LIB}}','{{SCH_LIB}}') Then IADRefreshIfOpen('{{MERGE_SCH_LIB}}');
        If ('{{MERGE_PCB_LIB}}' <> '') And Not SameText('{{MERGE_PCB_LIB}}','{{PCB_LIB}}') Then IADRefreshIfOpen('{{MERGE_PCB_LIB}}');
      Finally
        Client.EndDocumentLoad(False);
        If IADTarget <> Nil Then Client.ShowDocument(IADTarget);
      End;
      IADComponent := SchServer.LoadComponentFromLibrary('{{LIB_REF}}','{{SCH_LIB}}');
      If IADComponent = Nil Then Begin Status.Add('SYMBOL_NOT_FOUND'); Exit; End;
      IADTemplate := Trim(IADComponent.Designator.Text); IADPrefix := IADTemplate;
      SchServer.DestroySchObject(IADComponent);
      If Copy(IADPrefix,Length(IADPrefix),1) = '?' Then Delete(IADPrefix,Length(IADPrefix),1)
      Else
        While (Length(IADPrefix) > 0) And (Pos(Copy(IADPrefix,Length(IADPrefix),1),'0123456789') > 0) Do Delete(IADPrefix,Length(IADPrefix),1);
      IADOriginal := TStringList.Create;
      IADUsed := TStringList.Create;
      Try
        IADOriginal.Sorted := True;
        IADUsed.Sorted := True;
        IADNumber := IADNextDesignator(IADTarget.FileName,IADPrefix,IADOriginal,IADUsed);
        Client.ShowDocument(IADTarget);
        If IADNumber = 0 Then Begin Status.Add('DESIGNATOR_SCAN_FAILED'); Exit; End;
        IADSheet := SchServer.GetCurrentSchDocument;
        If IADSheet = Nil Then Begin Status.Add('NO_ACTIVE_SCH'); Exit; End;
        ResetParameters;
        AddStringParameter('LibReference','{{LIB_REF}}');
        AddStringParameter('Library','{{SCH_LIB}}');
        AddStringParameter('Designator',IADPrefix+'?');
        RunProcess('IntegratedLibrary:PlaceLibraryComponent');
        IADPlaced := IADNumberPlacedComponents(IADSheet,IADPrefix,IADTemplate,IADNumber,IADOriginal,IADUsed);
        If IADPlaced > 0 Then Status.Add('OK') Else Status.Add('NO_SYMBOL_PLACED');
      Finally
        IADUsed.Free;
        IADOriginal.Free;
      End;
      Client.ShowDocument(IADTarget);
    Except
      Status.Add('ERROR');
    End;
  Finally
    Status.SaveToFile('{{STATUS_PATH}}');
    Status.Free;
  End;
End;
";

        public const string PcbTemplate =
@"Procedure iDesignPlace;
Var Status,IADBoard,IADFootprint,IADIterator,IADPrimitive;
    IADX,IADY : Integer;
Begin
  Status := TStringList.Create;
  Try
    Try
      IADBoard := PCBServer.GetCurrentPCBBoard;
      If IADBoard = Nil Then Begin Status.Add('NO_ACTIVE_PCB'); Exit; End;
      If IADBoard.ChooseLocation(IADX,IADY,'选择封装放置位置') Then Begin
        IADFootprint := PCBServer.PCBObjectFactory(eComponentObject,eNoDimension,eCreate_Default);
        IADFootprint.Pattern := '{{FOOTPRINT}}';
        IADFootprint.SourceFootprintLibrary := '{{PCB_LIB}}';
        PCBServer.PreProcess;
        Try
          IADBoard.AddPCBObject(IADFootprint);
          If Not IADFootprint.LoadCompFromLibrary Then Begin
            IADBoard.RemovePCBObject(IADFootprint);
            Raise('Footprint load failed');
          End;
          IADIterator := IADFootprint.GroupIterator_Create;
          Try
            IADIterator.AddFilter_ObjectSet(AllObjects);
            IADPrimitive := IADIterator.FirstPCBObject;
            While IADPrimitive <> Nil Do Begin
              IADBoard.AddPCBObject(IADPrimitive);
              IADPrimitive := IADIterator.NextPCBObject;
            End;
          Finally
            IADFootprint.GroupIterator_Destroy(IADIterator);
          End;
          IADFootprint.MoveToXY(IADX,IADY);
          PCBServer.SendMessageToRobots(IADBoard.I_ObjectAddress,c_Broadcast,PCBM_BoardRegisteration,IADFootprint.I_ObjectAddress);
          IADBoard.SetState_DocumentHasChanged;
        Finally
          PCBServer.PostProcess;
        End;
        IADBoard.GraphicallyInvalidate;
        Status.Add('OK');
      End Else Begin
        Status.Add('PLACEMENT_CANCELED');
      End;
    Except
      Status.Add('ERROR');
    End;
  Finally
    Status.SaveToFile('{{STATUS_PATH}}');
    Status.Free;
  End;
End;
";

        public static Ack Run(ActionRequest action)
        {
            string workDir = Path.Combine(Path.GetTempPath(), "LcscAdKit");
            Directory.CreateDirectory(workDir);
            string statusPath = Path.Combine(workDir, action.id + ".status");
            if (File.Exists(statusPath)) { try { File.Delete(statusPath); } catch { } }

            string schlib = !string.IsNullOrEmpty(action.schlib) ? action.schlib : (action.library_path ?? "");
            string pcblib = !string.IsNullOrEmpty(action.pcblib) ? action.pcblib : (action.library_path ?? "");
            string mergeSchlib = action.merge_schlib ?? "";
            string mergePcblib = action.merge_pcblib ?? "";
            string libRef = !string.IsNullOrEmpty(action.part) ? action.part : (action.component_name ?? "");
            string footprint = !string.IsNullOrEmpty(action.footprint) ? action.footprint : (action.pattern_name ?? "");

            bool isPcb = (action.kind == "footprint_place");
            string tmpl = isPcb ? PcbTemplate : SchematicTemplate;

            string script = tmpl
                .Replace("{{SCH_LIB}}", HostSession.Pascal(schlib))
                .Replace("{{PCB_LIB}}", HostSession.Pascal(pcblib))
                .Replace("{{MERGE_SCH_LIB}}", HostSession.Pascal(mergeSchlib))
                .Replace("{{MERGE_PCB_LIB}}", HostSession.Pascal(mergePcblib))
                .Replace("{{LIB_REF}}", HostSession.Pascal(libRef))
                .Replace("{{FOOTPRINT}}", HostSession.Pascal(footprint))
                .Replace("{{STATUS_PATH}}", HostSession.Pascal(statusPath));

            string scriptPath = Path.Combine(workDir, action.id + ".pas");
            File.WriteAllText(scriptPath, script, new UTF8Encoding(false));

            Utils.RunCommand("ScriptingSystem:RunScriptFile",
                "FileName=" + scriptPath + "|ProcName=iDesignPlace");

            DateTime deadline = DateTime.UtcNow.AddSeconds(125);
            while (DateTime.UtcNow < deadline)
            {
                if (File.Exists(statusPath))
                {
                    string[] lines = File.ReadAllLines(statusPath, Encoding.UTF8);
                    if (lines.Length > 0)
                    {
                        string state = lines[0].Trim();
                        string msg = state;
                        if (state == "NO_ACTIVE_SCH") msg = "请在工程中打开并激活要放置的 SchDoc 原理图，再重新放置物料";
                        else if (state == "NO_ACTIVE_PCB") msg = "请打开并激活要放置封装的 PcbDoc 印制板文件，再重新放置";
                        else if (state == "DESIGNATOR_SCAN_FAILED") msg = "无法读取工程原理图中的已有位号，请打开相关图纸后重试";
                        else if (state == "SYMBOL_NOT_FOUND") msg = "AD 无法从当前 SchLib 读取符号 " + libRef + "，请检查符号库后重试";
                        else if (state == "PLACEMENT_FAILED") msg = "AD 未放置符号：放置已取消或当前库中的器件无法放置，请重新点击放置重试";
                        else if (state == "PLACEMENT_CANCELED") msg = "放置已取消。";
                        else if (state == "NO_SYMBOL_PLACED") msg = "AD 放置已结束，本次未新增符号。";
                        else if (state == "OK") msg = isPcb ? "AD 已放置封装。" : "AD 已放置符号。";

                        bool isSuccess = (state == "OK" || state == "NO_SYMBOL_PLACED" || state == "PLACEMENT_CANCELED");

                        try { File.Delete(statusPath); } catch { }
                        try { File.Delete(scriptPath); } catch { }

                        return new Ack
                        {
                            id = action.id,
                            ok = isSuccess,
                            state = isSuccess ? "done" : "error",
                            message = msg,
                            data = string.Join("\n", lines)
                        };
                    }
                }
                System.Threading.Thread.Sleep(200);
            }

            try { File.Delete(scriptPath); } catch { }
            return new Ack { id = action.id, ok = false, state = "error", message = "放置超时" };
        }
    }
}
