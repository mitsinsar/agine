// Starts one program inside a Windows AppContainer: no network, no other programs, and no files except those it was given.
// Written in C# 5, because Windows PowerShell compiles it with the compiler that comes with Windows.
using System;
using System.Collections;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Win32.SafeHandles;

namespace Agine
{
    public sealed class Finished
    {
        public int Code;
        public int Pid;
        public bool TimedOut;
        /// <summary>False when Windows refused the extra limits on clipboard and desktop, which happens inside some other jobs.</summary>
        public bool UiLimits;
        public double Seconds;
        public string Output = "";
    }

    public static class Sandbox
    {
        const int KeepOutput = 1000000;

        /// <summary>Makes the container and returns its SID as text, for giving it folders with icacls.</summary>
        public static string Create(string name)
        {
            IntPtr sid;
            int hr = CreateAppContainerProfile(name, name, "Runs generated Blender scripts", IntPtr.Zero, 0, out sid);
            if (hr != 0) Marshal.ThrowExceptionForHR(hr);
            try
            {
                IntPtr text;
                if (!ConvertSidToStringSid(sid, out text)) throw new Win32Exception();
                try { return Marshal.PtrToStringUni(text); } finally { LocalFree(text); }
            }
            finally { FreeSid(sid); }
        }

        public static void Delete(string name)
        {
            int hr = DeleteAppContainerProfile(name);
            if (hr != 0) Marshal.ThrowExceptionForHR(hr);
        }

        /// <summary>Starts Run on its own thread. Without a SID the program runs unprotected, to compare.</summary>
        public static Task<Finished> Start(string sid, string program, string[] args, string folder, IDictionary environment, int timeoutMs)
        {
            return Task.Factory.StartNew(delegate { return Run(sid, program, args, folder, environment, timeoutMs); },
                CancellationToken.None, TaskCreationOptions.LongRunning, TaskScheduler.Default);
        }

        public static Finished Run(string sidText, string program, string[] args, string folder, IDictionary environment, int timeoutMs)
        {
            bool boxed = !string.IsNullOrEmpty(sidText);
            List<IntPtr> memory = new List<IntPtr>();
            IntPtr sid = IntPtr.Zero, list = IntPtr.Zero, job = IntPtr.Zero;
            SafeFileHandle outRead = null, outWrite = null, inRead = null, inWrite = null;
            PROCESS_INFORMATION process = new PROCESS_INFORMATION();
            try
            {
                SECURITY_ATTRIBUTES inherit = new SECURITY_ATTRIBUTES();
                inherit.nLength = Marshal.SizeOf(typeof(SECURITY_ATTRIBUTES));
                inherit.bInheritHandle = 1;
                Check(CreatePipe(out outRead, out outWrite, ref inherit, 0));
                Check(CreatePipe(out inRead, out inWrite, ref inherit, 0));

                int count = boxed ? 3 : 1;
                IntPtr size = IntPtr.Zero;
                InitializeProcThreadAttributeList(IntPtr.Zero, count, 0, ref size);         // only asks for the size, so it always "fails"
                list = Marshal.AllocHGlobal(size);
                if (!InitializeProcThreadAttributeList(list, count, 0, ref size))
                {
                    int code = Marshal.GetLastWin32Error();
                    Marshal.FreeHGlobal(list);
                    list = IntPtr.Zero;
                    throw new Win32Exception(code);
                }
                // only these two handles go to the program, whatever else this process has open
                IntPtr handles = Allocate(memory, 2 * IntPtr.Size);
                Marshal.WriteIntPtr(handles, 0, outWrite.DangerousGetHandle());
                Marshal.WriteIntPtr(handles, IntPtr.Size, inRead.DangerousGetHandle());
                Check(UpdateProcThreadAttribute(list, 0, (IntPtr)HandleList, handles, (IntPtr)(2 * IntPtr.Size), IntPtr.Zero, IntPtr.Zero));
                if (boxed)
                {
                    Check(ConvertStringSidToSid(sidText, out sid));
                    SECURITY_CAPABILITIES capabilities = new SECURITY_CAPABILITIES();       // none, so also no network
                    capabilities.AppContainerSid = sid;
                    int length = Marshal.SizeOf(typeof(SECURITY_CAPABILITIES));
                    IntPtr at = Allocate(memory, length);
                    Marshal.StructureToPtr(capabilities, at, false);
                    Check(UpdateProcThreadAttribute(list, 0, (IntPtr)SecurityCapabilities, at, (IntPtr)length, IntPtr.Zero, IntPtr.Zero));
                    IntPtr policy = Allocate(memory, 4);
                    Marshal.WriteInt32(policy, 1);                                          // PROCESS_CREATION_CHILD_PROCESS_RESTRICTED
                    Check(UpdateProcThreadAttribute(list, 0, (IntPtr)ChildProcessPolicy, policy, (IntPtr)4, IntPtr.Zero, IntPtr.Zero));
                }

                STARTUPINFOEX start = new STARTUPINFOEX();
                start.StartupInfo.cb = Marshal.SizeOf(typeof(STARTUPINFOEX));
                start.StartupInfo.dwFlags = 0x100;                                          // STARTF_USESTDHANDLES
                start.StartupInfo.hStdInput = inRead.DangerousGetHandle();
                start.StartupInfo.hStdOutput = outWrite.DangerousGetHandle();
                start.StartupInfo.hStdError = outWrite.DangerousGetHandle();
                start.lpAttributeList = list;
                StringBuilder line = new StringBuilder(Quote(program));
                foreach (string a in args) line.Append(' ').Append(Quote(a));
                IntPtr block = Marshal.StringToHGlobalUni(Block(environment));
                memory.Add(block);

                // Suspended, so that it is in the job before its first instruction. Detached, so that it brings no console process along.
                const uint flags = 0x4 | 0x8 | 0x400 | 0x80000;
                Stopwatch clock = Stopwatch.StartNew();
                Check(CreateProcess(program, line, IntPtr.Zero, IntPtr.Zero, true, flags, block, folder, ref start, out process));
                Finished done = new Finished();
                done.Pid = process.dwProcessId;
                try
                {
                    job = PutInJob(process.hProcess, boxed, out done.UiLimits);
                    if (ResumeThread(process.hThread) == 0xFFFFFFFF) throw new Win32Exception();
                }
                catch
                {
                    TerminateProcess(process.hProcess, 1);
                    throw;
                }
                outWrite.Dispose();
                inRead.Dispose();
                inWrite.Dispose();

                StringBuilder text = new StringBuilder();
                Thread reader = new Thread(delegate() { Read(outRead, text); });
                reader.IsBackground = true;
                reader.Start();
                if (WaitForSingleObject(process.hProcess, (uint)timeoutMs) != 0)
                {
                    done.TimedOut = true;
                    TerminateJobObject(job, 1);
                    WaitForSingleObject(process.hProcess, 10000);
                }
                done.Seconds = clock.Elapsed.TotalSeconds;
                Check(GetExitCodeProcess(process.hProcess, out done.Code));
                CloseHandle(job);                                                           // stops anything that is left in it
                job = IntPtr.Zero;
                reader.Join(5000);
                lock (text) done.Output = text.ToString();
                return done;
            }
            finally
            {
                if (job != IntPtr.Zero) CloseHandle(job);
                if (process.hThread != IntPtr.Zero) CloseHandle(process.hThread);
                if (process.hProcess != IntPtr.Zero) CloseHandle(process.hProcess);
                if (list != IntPtr.Zero) { DeleteProcThreadAttributeList(list); Marshal.FreeHGlobal(list); }
                foreach (IntPtr m in memory) Marshal.FreeHGlobal(m);
                if (sid != IntPtr.Zero) LocalFree(sid);
                foreach (SafeFileHandle h in new[] { outRead, outWrite, inRead, inWrite }) if (h != null) h.Dispose();
            }
        }

        /// <summary>A job ends with its handle. A sandboxed program is also the only one allowed in it.</summary>
        static IntPtr PutInJob(IntPtr process, bool boxed, out bool uiLimits)
        {
            uiLimits = false;
            IntPtr job = NewJob(boxed);
            if (boxed)
            {
                uint all = 0xFF;                                                            // clipboard, other windows, desktop, display and shutdown
                Check(SetInformationJobObject(job, 4, ref all, 4));
                if (AssignProcessToJobObject(job, process)) { uiLimits = true; return job; }
                CloseHandle(job);                                                           // these limits cannot be nested in another job
                job = NewJob(true);
            }
            if (AssignProcessToJobObject(job, process)) return job;
            int code = Marshal.GetLastWin32Error();
            CloseHandle(job);
            throw new Win32Exception(code);
        }

        static IntPtr NewJob(bool alone)
        {
            IntPtr job = CreateJobObject(IntPtr.Zero, null);
            if (job == IntPtr.Zero) throw new Win32Exception();
            JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
            limits.BasicLimitInformation.LimitFlags = 0x2000 | (alone ? 0x8u : 0u);         // stop on close, number of processes
            limits.BasicLimitInformation.ActiveProcessLimit = alone ? 1u : 0u;
            Check(SetInformationJobObject(job, 9, ref limits, (uint)Marshal.SizeOf(limits)));
            return job;
        }

        static void Read(SafeFileHandle from, StringBuilder text)
        {
            try
            {
                using (StreamReader reader = new StreamReader(new FileStream(from, FileAccess.Read, 4096, false), new UTF8Encoding(false)))
                {
                    char[] part = new char[4096];
                    int n;
                    while ((n = reader.Read(part, 0, part.Length)) > 0)
                        lock (text)
                        {
                            text.Append(part, 0, n);
                            if (text.Length > 2 * KeepOutput) text.Remove(0, text.Length - KeepOutput);
                        }
                }
            }
            catch (IOException) { }
            catch (ObjectDisposedException) { }
        }

        static IntPtr Allocate(List<IntPtr> memory, int size)
        {
            IntPtr p = Marshal.AllocHGlobal(size);
            memory.Add(p);
            return p;
        }

        static string Block(IDictionary environment)
        {
            SortedDictionary<string, string> sorted = new SortedDictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (DictionaryEntry e in environment) sorted[e.Key.ToString()] = e.Value == null ? "" : e.Value.ToString();
            StringBuilder block = new StringBuilder();
            foreach (KeyValuePair<string, string> e in sorted) block.Append(e.Key).Append('=').Append(e.Value).Append('\0');
            return block.Append('\0').ToString();
        }

        /// <summary>Quotes one argument the way Windows programs take their command line apart.</summary>
        public static string Quote(string arg)
        {
            if (arg.Length > 0 && arg.IndexOfAny(new[] { ' ', '\t', '\n', '\v', '"' }) < 0) return arg;
            StringBuilder s = new StringBuilder("\"");
            int slashes = 0;
            foreach (char c in arg)
            {
                if (c == '\\') { slashes++; continue; }
                s.Append('\\', c == '"' ? 2 * slashes + 1 : slashes).Append(c);
                slashes = 0;
            }
            return s.Append('\\', 2 * slashes).Append('"').ToString();
        }

        static void Check(bool ok) { if (!ok) throw new Win32Exception(); }

        const int HandleList = 0x20002, SecurityCapabilities = 0x20009, ChildProcessPolicy = 0x2000E;

        [StructLayout(LayoutKind.Sequential)]
        struct SECURITY_ATTRIBUTES { public int nLength; public IntPtr lpSecurityDescriptor; public int bInheritHandle; }

        [StructLayout(LayoutKind.Sequential)]
        struct SECURITY_CAPABILITIES { public IntPtr AppContainerSid; public IntPtr Capabilities; public uint CapabilityCount; public uint Reserved; }

        [StructLayout(LayoutKind.Sequential)]
        struct STARTUPINFO
        {
            public int cb;
            public IntPtr lpReserved, lpDesktop, lpTitle;
            public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
            public short wShowWindow, cbReserved2;
            public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct STARTUPINFOEX { public STARTUPINFO StartupInfo; public IntPtr lpAttributeList; }

        [StructLayout(LayoutKind.Sequential)]
        struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }

        [StructLayout(LayoutKind.Sequential)]
        struct JOBOBJECT_BASIC_LIMIT_INFORMATION
        {
            public long PerProcessUserTimeLimit, PerJobUserTimeLimit;
            public uint LimitFlags;
            public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass, SchedulingClass;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct IO_COUNTERS { public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount, ReadTransferCount, WriteTransferCount, OtherTransferCount; }

        [StructLayout(LayoutKind.Sequential)]
        struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        {
            public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
            public IO_COUNTERS IoInfo;
            public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
        }

        [DllImport("userenv.dll", CharSet = CharSet.Unicode)]
        static extern int CreateAppContainerProfile(string name, string displayName, string description, IntPtr capabilities, uint count, out IntPtr sid);
        [DllImport("userenv.dll", CharSet = CharSet.Unicode)]
        static extern int DeleteAppContainerProfile(string name);
        [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern bool ConvertSidToStringSid(IntPtr sid, out IntPtr text);
        [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern bool ConvertStringSidToSid(string text, out IntPtr sid);
        [DllImport("advapi32.dll")]
        static extern IntPtr FreeSid(IntPtr sid);
        [DllImport("kernel32.dll")]
        static extern IntPtr LocalFree(IntPtr memory);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool CreatePipe(out SafeFileHandle read, out SafeFileHandle write, ref SECURITY_ATTRIBUTES attributes, uint size);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr attribute, IntPtr value, IntPtr size, IntPtr previous, IntPtr returnSize);
        [DllImport("kernel32.dll")]
        static extern void DeleteProcThreadAttributeList(IntPtr list);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true, EntryPoint = "CreateProcessW")]
        static extern bool CreateProcess(string program, StringBuilder line, IntPtr processAttributes, IntPtr threadAttributes, bool inheritHandles, uint flags,
            IntPtr environment, string folder, ref STARTUPINFOEX start, out PROCESS_INFORMATION process);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern IntPtr CreateJobObject(IntPtr attributes, string name);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool SetInformationJobObject(IntPtr job, int kind, ref JOBOBJECT_EXTENDED_LIMIT_INFORMATION info, uint length);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool SetInformationJobObject(IntPtr job, int kind, ref uint info, uint length);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool TerminateJobObject(IntPtr job, uint code);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool TerminateProcess(IntPtr process, uint code);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern uint ResumeThread(IntPtr thread);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern uint WaitForSingleObject(IntPtr handle, uint ms);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool GetExitCodeProcess(IntPtr process, out int code);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool CloseHandle(IntPtr handle);
    }
}
