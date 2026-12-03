#!/usr/bin/env bash
# Khôi phục cài đặt nguồn như trước khi treo máy qua đêm
gsettings set org.cinnamon.settings-daemon.plugins.power sleep-inactive-ac-type 'suspend'
gsettings set org.cinnamon.settings-daemon.plugins.power sleep-inactive-battery-type 'suspend'
gsettings set org.cinnamon.settings-daemon.plugins.power sleep-inactive-ac-timeout 0
gsettings set org.cinnamon.settings-daemon.plugins.power sleep-inactive-battery-timeout 0
gsettings set org.cinnamon.settings-daemon.plugins.power sleep-display-ac 1800
gsettings set org.cinnamon.settings-daemon.plugins.power sleep-display-battery 1800
gsettings set org.cinnamon.settings-daemon.plugins.power idle-dim-ac false
gsettings set org.cinnamon.settings-daemon.plugins.power idle-dim-battery true
gsettings set org.cinnamon.settings-daemon.plugins.power idle-dim-time 90
gsettings set org.cinnamon.settings-daemon.plugins.power inhibit-lid-switch true
gsettings set org.cinnamon.desktop.screensaver idle-activation-enabled true
gsettings set org.cinnamon.desktop.screensaver lock-enabled true
gsettings set org.cinnamon.desktop.session idle-delay uint32 0
xset s on; xset +dpms; xset s blank
