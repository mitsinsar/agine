using System.Linq; using UnityEditor; using UnityEngine; using System.Collections.Generic;
public static class Try {
  static List<Vector3> Points(GameObject g) {
    var r = new List<Vector3>();
    foreach (var f in g.GetComponentsInChildren<MeshFilter>()) foreach (var v in f.sharedMesh.vertices) r.Add(f.transform.TransformPoint(v));
    return r;
  }
  static Transform Find(Transform t, string n) { return t.GetComponentsInChildren<Transform>().FirstOrDefault(x => x.name == n); }
  public static void Run() {
    foreach (var who in new[] { "cap", "inn" }) {
      var path = $"Assets/{who}/character.fbx";
      var clips = AssetDatabase.LoadAllAssetsAtPath(path).OfType<AnimationClip>().Where(c => !c.name.StartsWith("__")).ToArray();
      var c0 = Object.Instantiate(AssetDatabase.LoadAssetAtPath<GameObject>(path));
      var skin = c0.GetComponentInChildren<SkinnedMeshRenderer>();
      Debug.Log($"TRY {who} bones={skin.bones.Length} height={skin.bounds.size.y:F2} clips: {string.Join(", ", clips.Select(c => $"{c.name} {c.length:F2}s"))}");
      Debug.Log($"TRY {who} children: {string.Join(", ", c0.GetComponentsInChildren<Transform>().Select(t => t.name))}");
      foreach (var m in skin.sharedMaterials) Debug.Log($"TRY {who} material {m.name} shader={m.shader.name} texture={(m.mainTexture ? m.mainTexture.name + " " + m.mainTexture.width + "x" + m.mainTexture.height : "none")}");
      foreach (var g in new[] { "weapon", "shield" }) {
        var file = AssetDatabase.LoadAssetAtPath<GameObject>($"Assets/{who}/{g}.fbx"); if (!file) continue;
        var bone = Find(c0.transform, g); var own = Find(c0.transform, g + "_model").gameObject;
        var other = Object.Instantiate(file, bone, false);
        other.transform.localPosition = Vector3.zero; other.transform.localRotation = Quaternion.identity; other.transform.localScale = Vector3.one;
        float worst = 0, moved = 0; Vector3? first = null;
        foreach (var clip in clips) for (int i = 0; i < 5; i++) {
          clip.SampleAnimation(c0, clip.length * i / 5f);
          var A = Points(own); var B = Points(other);
          for (int k = 0; k < A.Count; k += 7) worst = Mathf.Max(worst, B.Min(b => Vector3.Distance(b, A[k])));
          first ??= A[0]; moved = Mathf.Max(moved, Vector3.Distance(A[0], first.Value));
        }
        var L = bone.worldToLocalMatrix * own.transform.localToWorldMatrix;
        Debug.Log($"TRY {who} {g}: furthest from own gear {worst * 1000:F2} mm, moved {moved:F2} m, own rot {own.transform.localEulerAngles} scale {own.transform.localScale} bone scale {bone.lossyScale}, file child scale {other.transform.lossyScale}");
        Debug.Log($"TRY   own in bone: {string.Join(" ", Points(own).Take(4).Select(v => bone.InverseTransformPoint(v).ToString("F3")))} | file in bone: {string.Join(" ", Points(other).Take(4).Select(v => bone.InverseTransformPoint(v).ToString("F3")))}");
      }
    }
  }
}
