FORWARD PROXY - upxu.net -> captcha.kietvh.io.vn
=================================================

Cong cu: forward-proxy.exe (Go, static, khong can cai Node/Python).
Chi bind 127.0.0.1:80 tren may Windows cua ban.

YEU CAU
-------
- Windows 10/11 x64.
- Quyen Administrator (de bind port 80).
- Port 80 dang trong.

CACH DUNG
---------
1) Them hosts (mo Notepad bang quyen Administrator):

   File: C:\Windows\System32\drivers\etc\hosts
   Them dong:
      127.0.0.1 upxu.net

   Mo Command Prompt va chay:
      ipconfig /flushdns

2) Chay proxy:

   Chuot phai forward-proxy.bat -> "Run as administrator"
   (hoac chay truc tiep forward-proxy.exe trong PowerShell Admin)

3) Test:

   curl.exe http://upxu.net/healthz

   Ket qua dung:
   {"status":"ok","runtime":"cloudflare-worker",...}

4) Mo game/J2ME, client goi http://upxu.net se di qua proxy den Worker.

DUNG PROXY
----------
- Ctrl+C trong cua so proxy, hoac dong cua so.

QUAY LAI GO LOCAL
-----------------
- Dung proxy.
- Chay run.bat (captcha-server) bang quyen Administrator.
  run.bat se tu bind hosts va chay Go server o port 80.

LUU Y
-----
- Worker free chi hop voi captcha le te; gui don dap se bi loi 1102
  (Worker exceeded resource limits). Muon on dinh thi Workers Paid.
- Worker da port du action: deCaptcha, getDefaultData, getPeriodCaptcha,
  getFishing, getAvData, saveAvData.
- Exe khong ky so, Windows SmartScreen co the hien:
  More info -> Run anyway.
- Port 80 bi chiem (IIS, Skype...): tat dich vu do truoc.
  Kiem tra: netstat -ano | findstr :80
