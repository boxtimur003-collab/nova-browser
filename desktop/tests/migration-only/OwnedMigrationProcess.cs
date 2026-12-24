// QA-only Windows Job Object supervisor for fixed synthetic installer migration.
// This helper cannot run arbitrary executable names, commands, or profiles.
using System;
using System.IO;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

internal static class OwnedMigrationProcess {
    const uint CREATE_SUSPENDED=0x4, CREATE_UNICODE_ENVIRONMENT=0x400, KILL_ON_JOB_CLOSE=0x2000, WAIT_OBJECT_0=0, WAIT_TIMEOUT=258;
    const string Repo="boxtimur003-collab/nova-browser", Ref="refs/heads/qa/timurbrowser-v5-migration-only-dec24";
    [StructLayout(LayoutKind.Sequential)] struct StartupInfo {public int cb;public IntPtr reserved,desktop,title;public int x,y,xSize,ySize,xChars,yChars,fillAttribute;public uint flags;public short showWindow,reserved2;public IntPtr reserved2Pointer,stdInput,stdOutput,stdError;}
    [StructLayout(LayoutKind.Sequential)] struct ProcessInfo {public IntPtr process,thread;public uint processId,threadId;}
    [StructLayout(LayoutKind.Sequential)] struct BasicLimits {public long perProcessUserTime,perJobUserTime;public uint flags;public UIntPtr minimumWorkingSet,maximumWorkingSet;public uint activeProcessLimit;public UIntPtr affinity;public uint priorityClass,schedulingClass;}
    [StructLayout(LayoutKind.Sequential)] struct IoCounters {public ulong read,write,other,readBytes,writeBytes,otherBytes;}
    [StructLayout(LayoutKind.Sequential)] struct ExtendedLimits {public BasicLimits basic;public IoCounters io;public UIntPtr processMemory,jobMemory,peakProcessMemory,peakJobMemory;}
    [StructLayout(LayoutKind.Sequential)] struct Accounting {public long totalUser,totalKernel,periodUser,periodKernel;public uint pageFaults,totalProcesses,activeProcesses,totalTerminatedProcesses;}
    [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr attrs,string name);
    [DllImport("kernel32.dll",SetLastError=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool SetInformationJobObject(IntPtr job,int info,ref ExtendedLimits limits,uint size);
    [DllImport("kernel32.dll",SetLastError=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool QueryInformationJobObject(IntPtr job,int info,out Accounting accounting,uint size,IntPtr returned);
    [DllImport("kernel32.dll",SetLastError=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
    [DllImport("kernel32.dll",SetLastError=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool TerminateJobObject(IntPtr job,uint code);
    [DllImport("kernel32.dll",SetLastError=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool TerminateProcess(IntPtr process,uint code);
    [DllImport("kernel32.dll",SetLastError=true)] static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll",SetLastError=true)] static extern uint WaitForSingleObject(IntPtr handle,uint ms);
    [DllImport("kernel32.dll",SetLastError=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetExitCodeProcess(IntPtr process,out uint code);
    [DllImport("kernel32.dll",SetLastError=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool CreateProcess(string application,StringBuilder command,IntPtr processAttrs,IntPtr threadAttrs,bool inherit,uint flags,IntPtr env,string cwd,ref StartupInfo startup,out ProcessInfo info);
    static void Check(bool v){if(!v)throw new InvalidOperationException("QA guard");}
    static string Env(string n){return Environment.GetEnvironmentVariable(n)??"";}
    static string Full(string raw){Check(Path.IsPathRooted(raw)&&raw.IndexOfAny(new char[]{'\r','\n','\0','"'})<0);return Path.GetFullPath(raw).TrimEnd(Path.DirectorySeparatorChar);}
    static bool Eq(string a,string b){return String.Equals(a,b,StringComparison.OrdinalIgnoreCase);}
    static bool Under(string p,string root){return p.StartsWith(root+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase);}
    static void OrdinaryDirectory(string p){Check(Directory.Exists(p)&&(File.GetAttributes(p)&FileAttributes.ReparsePoint)==0);}
    static void ContainedFile(string p,string root,string name){Check(Under(p,root)&&Eq(Path.GetFileName(p),name));OrdinaryDirectory(root);string dir=Path.GetDirectoryName(p);while(!Eq(dir,root)){Check(Under(dir,root));OrdinaryDirectory(dir);dir=Path.GetDirectoryName(dir);}Check(File.Exists(p)&&(File.GetAttributes(p)&(FileAttributes.ReparsePoint|FileAttributes.Directory))==0);}
    static void VerifyInstaller(string p,string expected,long requiredBytes){Check(Regex.IsMatch(expected,"^[0-9a-f]{64}$"));using(var sha=SHA256.Create())using(var stream=new FileStream(p,FileMode.Open,FileAccess.Read,FileShare.Read)){Check(stream.Length>0&&stream.Length<268435456&&(requiredBytes==0||stream.Length==requiredBytes));string actual=BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","").ToLowerInvariant();Check(actual==expected);}}
    static string EnvBlock(){var names=new string[]{"SystemRoot","WINDIR","PATH","PATHEXT","COMSPEC","TEMP","TMP","APPDATA","LOCALAPPDATA","USERPROFILE","USERNAME","USERDOMAIN","HOMEDRIVE","HOMEPATH","PROGRAMDATA","ProgramFiles","ProgramFiles(x86)","CommonProgramFiles","CommonProgramFiles(x86)","NUMBER_OF_PROCESSORS","PROCESSOR_ARCHITECTURE","NO_PROXY","NODE_USE_ENV_PROXY"};Array.Sort(names,StringComparer.OrdinalIgnoreCase);var block=new StringBuilder();foreach(string n in names){string v=Env(n);if(v.Length>0)block.Append(n).Append('=').Append(v).Append('\0');}return block.Append('\0').ToString();}
    static int Run(string exe,string command,uint timeout,string cwd){IntPtr job=IntPtr.Zero,environment=IntPtr.Zero;var child=new ProcessInfo();bool assigned=false,clean=false;try{
        job=CreateJobObject(IntPtr.Zero,null);Check(job!=IntPtr.Zero);
        var limits=new ExtendedLimits();limits.basic.flags=KILL_ON_JOB_CLOSE;Check(SetInformationJobObject(job,9,ref limits,(uint)Marshal.SizeOf(typeof(ExtendedLimits))));
        var si=new StartupInfo();si.cb=Marshal.SizeOf(typeof(StartupInfo));environment=Marshal.StringToHGlobalUni(EnvBlock());
        Check(CreateProcess(exe,new StringBuilder(command),IntPtr.Zero,IntPtr.Zero,false,CREATE_SUSPENDED|CREATE_UNICODE_ENVIRONMENT,environment,cwd,ref si,out child));
        // Child and descendants cannot execute before non-inherited job is established.
        Check(AssignProcessToJobObject(job,child.process));assigned=true;Check(ResumeThread(child.thread)!=UInt32.MaxValue);
        Console.WriteLine("OWNED_PID="+child.processId.ToString(System.Globalization.CultureInfo.InvariantCulture));Console.Out.Flush();
        Check(WaitForSingleObject(child.process,timeout)==WAIT_OBJECT_0);uint ec;Check(GetExitCodeProcess(child.process,out ec));Check(ec==0);
        var elapsed=Stopwatch.StartNew();while(elapsed.ElapsedMilliseconds<8000){Accounting a;Check(QueryInformationJobObject(job,1,out a,(uint)Marshal.SizeOf(typeof(Accounting)),IntPtr.Zero));if(a.activeProcesses==0){clean=true;Console.WriteLine("OWNED_TREE_CLEAN");Console.Out.Flush();return 0;}Thread.Sleep(100);}return 12;
    }finally{
        if(!clean&&child.process!=IntPtr.Zero){if(assigned&&job!=IntPtr.Zero)TerminateJobObject(job,13);else if(WaitForSingleObject(child.process,0)==WAIT_TIMEOUT)TerminateProcess(child.process,13);WaitForSingleObject(child.process,2000);}
        if(job!=IntPtr.Zero)CloseHandle(job);if(child.thread!=IntPtr.Zero)CloseHandle(child.thread);if(child.process!=IntPtr.Zero)CloseHandle(child.process);if(environment!=IntPtr.Zero)Marshal.FreeHGlobal(environment);
    }}
    static int Main(string[] args){try{
        Check(Environment.OSVersion.Platform==PlatformID.Win32NT&&Environment.Is64BitOperatingSystem&&Env("RUNNER_ARCH")=="X64"&&Env("GITHUB_ACTIONS")=="true"&&Env("RUNNER_ENVIRONMENT")=="github-hosted"&&Env("RUNNER_OS")=="Windows"&&Env("GITHUB_REPOSITORY")==Repo&&Env("GITHUB_REF")==Ref&&Env("GITHUB_EVENT_NAME")=="push"&&Env("GITHUB_RUN_ATTEMPT")=="1");
        string temp=Full(Env("RUNNER_TEMP")),root=Full(Env("TIMUR_MIGRATION_ROOT")),workspace=Full(Env("GITHUB_WORKSPACE"));OrdinaryDirectory(temp);Check(Eq(Path.GetDirectoryName(root),temp)&&Regex.IsMatch(Path.GetFileName(root),"^tb-migration-[a-f0-9]{32}$",RegexOptions.IgnoreCase));OrdinaryDirectory(root);
        string target=Path.Combine(root,"installed"),oldArtifact=Full(Env("TIMUR_MIGRATION_LEGACY_INSTALLER")),newArtifact=Full(Env("TIMUR_MIGRATION_CANDIDATE_INSTALLER"));
        Check(args.Length>=1&&args.Length<=2);string phase=args[0],exe,command;uint timeout;
        if(phase=="legacy-install"||phase=="candidate-install"){
            Check(args.Length==1);bool old=phase=="legacy-install";exe=old?oldArtifact:newArtifact;ContainedFile(exe,old?Path.Combine(temp,"tb-legacy"):Path.Combine(workspace,"desktop","dist"),old?"Nova-Setup-0.1.0.exe":"TimurBrowser-Setup-0.1.0.exe");Check(Env("TIMUR_MIGRATION_CANDIDATE_SHA256")=="0afbeeabd8790282203bdd8b022ed848e99a3f6e1c2ecb92fdac88861ca35f64");VerifyInstaller(exe,old?"07e368fbde1ca8297072169db1fdda0a9d42c852773883618404310481261c4f":"0afbeeabd8790282203bdd8b022ed848e99a3f6e1c2ecb92fdac88861ca35f64",old?81936291L:121978924L);
            try{FileAttributes attr=File.GetAttributes(target);Check((attr&FileAttributes.Directory)!=0&&(attr&FileAttributes.ReparsePoint)==0);OrdinaryDirectory(target);}catch(FileNotFoundException){}catch(DirectoryNotFoundException){}command="\""+exe+"\" /S /D="+target;timeout=90000;
        }else if(phase=="legacy-browser"||phase=="candidate-browser"){
            Check(args.Length==2);int port;Check(Int32.TryParse(args[1],out port)&&port>1024&&port<65536);OrdinaryDirectory(target);exe=Path.Combine(target,phase=="legacy-browser"?"Nova.exe":"TimurBrowser.exe");ContainedFile(exe,target,Path.GetFileName(exe));
            command="\""+exe+"\" --remote-debugging-address=127.0.0.1 --remote-debugging-port="+port+" --disable-background-networking \"--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost\"";timeout=90000;
        }else throw new InvalidOperationException("QA phase");
        return Run(exe,command,timeout,root);
    }catch{return 14;}}
}
