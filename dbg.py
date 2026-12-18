import sys  
with open('.github/workflows/caelus-ci.yml', 'rb') as f:  
    content = f.read()  
idx = content.find(b'READ_ONLY_GITHUB_TOKEN')  
for i, b in enumerate(content[idx:idx+100]):  
