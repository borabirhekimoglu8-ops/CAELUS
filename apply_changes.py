with open('src/map/MaritimeMapScene.tsx', 'r', encoding='utf-8') as f: 
    content = f.read() 
  
# 1. Add state  
old1 = 'liveAisVesselsRef.current = liveAisVessels;\r\n  globeModeRef.current = effectiveGlobeMode;'  
 
