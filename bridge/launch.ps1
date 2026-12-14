$ErrorActionPreference='Stop'
$files=@('game.cs','capture.cs','input.cs','coin.cs','labels.cs','table.cs','opening.cs','service.cs' | ForEach-Object { Join-Path $pwd.Path $_ })
$fx="$env:windir\Microsoft.NET\Framework64\v4.0.30319"; $md="$env:windir\System32\WinMetadata"
$refs=@('System.Drawing.dll','System.Web.Extensions.dll','System.Runtime.dll','System.Runtime.InteropServices.WindowsRuntime.dll',(Get-ChildItem "$env:windir\Microsoft.NET\assembly\GAC_MSIL\System.Runtime.WindowsRuntime\*\System.Runtime.WindowsRuntime.dll" | Select-Object -First 1).FullName)+@('Foundation','Graphics','Globalization','Media','Storage' | ForEach-Object { "$md\Windows.$_.winmd" }); 

$compiler=New-Object Microsoft.CSharp.CSharpCodeProvider
$options=New-Object System.CodeDom.Compiler.CompilerParameters
$options.GenerateInMemory=$true
$options.CompilerOptions="/codepage:65001 /platform:x64 /optimize+"
$options.ReferencedAssemblies.AddRange([string[]]($refs+@('System.dll','System.Core.dll')))
$result=$compiler.CompileAssemblyFromFile($options,[string[]]$files)
if($result.Errors.HasErrors){throw (($result.Errors|ForEach-Object {$_.ToString()}) -join [Environment]::NewLine)}

[JiuguiBridge]::Run()
