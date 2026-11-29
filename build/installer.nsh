; Permite que los celulares de la red local se conecten sin que Windows pregunte por el firewall.
; Solo redes privadas y de dominio (no redes públicas como las de un bar o aeropuerto).
!macro customInstall
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Sonidin 3000"'
  nsExec::Exec 'netsh advfirewall firewall add rule name="Sonidin 3000" dir=in action=allow program="$INSTDIR\sonidin-3000.exe" enable=yes profile=private,domain'
!macroend

!macro customUnInstall
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Sonidin 3000"'
!macroend
